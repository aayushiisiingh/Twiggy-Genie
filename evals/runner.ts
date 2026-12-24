import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  readFileSync,
  existsSync,
  writeFileSync,
  renameSync,
  mkdirSync,
} from "node:fs";
import { actor, dataset, lab, settings, type Turn } from "./harness.js";
import type { Dataset } from "../apps/api/src/dataset.js";
export type RecordRow = Dataset["intents"][number] & {
  turns: Turn[];
  problem?: string;
};
const { values: v } = parseArgs({
  options: {
    name: { type: "string", default: "local" },
    resume: { type: "boolean" },
    intent: { type: "string" },
    range: { type: "string" },
    limit: { type: "string" },
    concurrency: { type: "string", default: "1" },
    pause: { type: "string", default: "8500" },
  },
});
const n = Number(v.concurrency),
  pause = Number(v.pause);
if (
  ["adversarial", "multi", "multi-swap", "final"].includes(v.name) ||
  !/^[a-z0-9-]+$/.test(v.name) ||
  ![1, 2].includes(n) ||
  !Number.isInteger(pause) ||
  pause < 500
)
  throw Error("Check name, concurrency (1 or 2) and pause (>=500ms)");
if (v.limit && !/^(?:[1-9]|[1-3][0-9]|40)$/.test(v.limit))
  throw Error("Limit must be 1 through 40");
let selected = dataset.intents;
const validId = (id: string) =>
  dataset.intents.some((i) => String(i.id) === id);
if (v.range !== undefined) {
  if (v.range.split("-").length !== 2 || !v.range.split("-").every(validId))
    throw Error("Use an inclusive range such as 1-10");
  const [a, b] = v.range.split("-").map(Number);
  selected = selected.filter((i) => i.id >= a! && i.id <= b!);
}
if (v.intent !== undefined) {
  if (!v.intent.split(",").every(validId))
    throw Error("Use comma-separated IDs between 1 and 40");
  const ids = v.intent.split(",").map(Number);
  selected = selected.filter((i) => ids.includes(i.id));
}
if (v.limit) selected = selected.slice(0, Number(v.limit));
if (!selected.length) throw Error("No matching cases");
mkdirSync("evals/results", { recursive: true });
const file = "evals/results/" + v.name + ".raw.json";
const setup = {
  ...settings,
  concurrency: n,
  pause,
  ids: selected.map((i) => i.id),
};
const run: { config: typeof setup; started: string; rows: RecordRow[] } =
  existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { config: setup, started: new Date().toISOString(), rows: [] };
if (
  existsSync(file) &&
  (!v.resume || JSON.stringify(run.config) !== JSON.stringify(setup))
)
  throw Error("Use --resume with identical configuration or a fresh --name");
function save() {
  writeFileSync(file + ".tmp", JSON.stringify(run, null, 2) + "\n");
  renameSync(file + ".tmp", file);
}
const pending = selected.filter((i) => !run.rows.some((r) => r.id === i.id));
if (pending.length) {
  const { base, close } = await lab();
  let cooldown = 0,
    limited = 0;
  async function worker() {
    while (pending.length && limited < 3) {
      await delay(Math.max(0, cooldown - Date.now()));
      const original = pending.shift();
      if (!original) return;
      const row: RecordRow = { ...original, turns: [], problem: "interrupted" };
      run.rows.push(row);
      save();
      try {
        const a = await actor(base, row.profile);
        const first = await a.turn(row.text);
        row.turns.push(first);
        if (
          !first.error &&
          first.preview &&
          first.stage === "AWAITING_CONFIRMATION" &&
          !first.orders.length
        ) {
          const yes = await a.turn("yes");
          row.turns.push(yes);
          if (
            !yes.error &&
            yes.stage === "AWAITING_HIGH_VALUE_CONFIRMATION" &&
            !yes.orders.length &&
            first.preview.total > 2000
          )
            row.turns.push(await a.turn("yes"));
        }
        delete row.problem;
      } catch {
        row.problem = "infrastructure";
      }
      save();
      const status =
        row.turns.find((t) => t.error)?.error ??
        row.problem ??
        row.turns.at(-1)?.stage;
      console.log(row.id, status, row.turns.flatMap((t) => t.calls).join(" "));
      if (status === "PROVIDER_RATE_LIMITED") {
        limited++;
        cooldown = Date.now() + 30000 * limited;
      } else if (row.turns.some((t) => t.llm.length)) limited = 0;
      if (pending.length) await delay(pause);
    }
  }
  try {
    await Promise.all(Array.from({ length: n }, worker));
  } finally {
    await close();
  }
  if (pending.length) {
    console.error("Paused after rate limits. Resume later.");
    process.exitCode = 2;
  }
}
