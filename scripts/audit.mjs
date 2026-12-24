import "./scan.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import process from "node:process";
const log = globalThis.console.log;
const dir = "data/twiggy_genie_v1/";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const zip = process.argv[2];
if (zip) {
  assert.equal(
    createHash("sha256").update(readFileSync(zip)).digest("hex"),
    "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f",
  );
  for (const name of [
    "README.md",
    "restaurants.json",
    "restaurants.csv",
    "dishes.json",
    "dishes.csv",
    "intents.json",
  ]) {
    assert(
      readFileSync(dir + name).equals(
        execFileSync("unzip", ["-p", zip, "twiggy_genie_v1/" + name], {
          maxBuffer: 4000000,
        }),
      ),
      name,
    );
  }
  log("Archive and all six files match");
}
const restaurants = read(dir + "restaurants.json"),
  dishes = read(dir + "dishes.json"),
  intents = read(dir + "intents.json");
assert.equal(restaurants.filter((r) => !r.is_open).length, 9);
assert.equal(dishes.filter((d) => d.spice_level === 0).length, 430);
const folder = "evals/results/";
if (existsSync(folder + "adversarial.json")) {
  const probes = read(folder + "adversarial.json").results;
  assert.equal(new Set(probes.map((p) => p.name)).size, 25);
  assert(
    probes.every(
      (p) => p.pass && p.checks.includes("database state and ownership"),
    ),
  );
  assert.equal(
    probes.filter((p) => p.name.startsWith("malicious description")).length,
    8,
  );
  log("25 independent probes, including 8 injections");
} else
  log(
    "No local adversarial evidence. Run npm run eval:adversarial to check it.",
  );
const selected = process.argv[3];
if (selected && !/^[a-z0-9-]+$/.test(selected))
  throw Error("Invalid batch name");
for (const name of selected
  ? [selected]
  : ["final", "release-candidate", "conflict-recheck", "publication-p0"]) {
  if (!selected && !existsSync(folder + name + ".json")) {
    log("No local evidence for", name);
    continue;
  }
  const { rows, summary, config } = read(folder + name + ".json");
  if (name !== "final") assert(!config.batches, "Expected one independent run");
  const raw = (config.batches ?? [name])
    .flatMap((n) => read(folder + n + ".raw.json").rows)
    .sort((a, b) => a.id - b.id);
  const cases =
    name === "conflict-recheck"
      ? intents.filter((r) =>
          [1, 3, 7, 9, 10, 12, 19, 26, 33, 40].includes(r.id),
        )
      : intents;
  assert.equal(rows.length, cases.length);
  assert.equal(raw.length, cases.length);
  for (const [i, r] of rows.entries()) {
    const { id, profile, text, expect, turns } = r;
    assert.deepEqual({ id, profile, text, expect }, cases[i]);
    assert.deepEqual({ id, profile, text, expect, turns }, raw[i]);
    assert.equal(turns[0].text, text);
    for (const t of turns)
      assert.deepEqual(
        t.calls,
        t.tools.map((tool) => tool.name),
      );
  }
  const turns = rows.flatMap((r) => r.turns),
    llm = turns.flatMap((t) => t.llm);
  const count = (fn) => rows.filter(fn).length;
  const totals = {
    attempted: rows.length,
    completed: count((r) => r.completed),
    successes: count((r) => r.success),
    violationIds: rows.filter((r) => r.violations.length).map((r) => r.id),
    modelCases: count((r) => r.turns.some((t) => t.llm.length)),
    reportedInput: llm.reduce((a, c) => a + (c.usage?.input ?? 0), 0),
    reportedOutput: llm.reduce((a, c) => a + (c.usage?.output ?? 0), 0),
  };
  for (const [key, value] of Object.entries(totals))
    assert.deepEqual(summary[key], value, key);
  const clarifications = count(
    (r) =>
      r.turns.every((t) => !t.llm.length) && r.category === "clarification",
  );
  const calls = turns.reduce((s, t) => s + t.tools.length, 0);
  const avgMs = turns.reduce((s, t) => s + t.ms, 0) / rows.length;
  assert.equal(summary.caseMs.mean, +avgMs.toFixed(2));
  assert.equal(summary.calls.mean, +(calls / rows.length).toFixed(2));
  const cost =
    (totals.reportedInput * config.inputRate +
      totals.reportedOutput * config.outputRate) /
    1e6;
  if (llm.every((c) => c.usage))
    assert(Math.abs(cost - summary.estimatedUsd) < 1e-8);
  if (name === "final")
    assert.deepEqual(
      [
        totals.successes,
        totals.modelCases,
        totals.violationIds.length,
        clarifications,
      ],
      [37, 34, 0, 6],
    );
  log(name, totals, { clarifications, calls, avgMs, reportedCost: cost });
}
