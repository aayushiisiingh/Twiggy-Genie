import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadDataset } from "../apps/api/src/dataset.js";
import type { RecordRow } from "./runner.js";
import { score } from "./scoring.js";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
const {
  values: { name: selected },
} = parseArgs({ options: { name: { type: "string" } } });
if (selected !== undefined && !/^[a-z0-9-]+$/.test(selected))
  throw Error("Invalid batch name");
const db = loadDataset();
const root = "evals/results/";
function stats(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b),
    n = sorted.length;
  if (!n) return null;
  return {
    mean: +(sorted.reduce((a, b) => a + b, 0) / n).toFixed(2),
    median: (sorted[Math.floor((n - 1) / 2)]! + sorted[Math.floor(n / 2)]!) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1],
  };
}
function rate(a: number, b: number) {
  return b ? a + "/" + b + " (" + ((100 * a) / b).toFixed(1) + "%)" : "n/a";
}
function count(names: string[]) {
  return Object.fromEntries(
    Object.entries(Object.groupBy(names, (x) => x)).map(([k, v]) => [
      k,
      v!.length,
    ]),
  );
}
const sections = [
  selected
    ? "# Independent run · " +
      selected +
      "\n\nOnly this raw checkpoint is included. See [scoring protocol](../README.md)."
    : "# Original evaluation results\n\n40 independent profiles per full run, 13 unique requests. Final combines two disjoint batches (recheck and remaining), each case once. Rates use all attempted cases unless marked completed or exercised. Latencies are in milliseconds. Unknown usage is excluded only from known token subtotals. See [protocol](../README.md).",
];
const inputs = new Map<
  string,
  { rows: RecordRow[]; started: string; config: Record<string, unknown> }
>();
for (const file of readdirSync(root).filter((f) => f.endsWith(".raw.json"))) {
  if (selected && file !== selected + ".raw.json") continue;
  inputs.set(
    file.split(".")[0]!,
    JSON.parse(readFileSync(root + file, "utf8")),
  );
}
if (selected && !inputs.has(selected)) throw Error("Unknown raw checkpoint");
const retry = inputs.get("recheck"),
  rest = inputs.get("remaining");
if (retry && rest && retry.rows.length + rest.rows.length === 40) {
  const { ids: _i, ...a } = retry.config,
    { ids: _j, ...b } = rest.config;
  assert.deepEqual(a, b);
  const rows = [...retry.rows, ...rest.rows].sort((x, y) => x.id - y.id);
  assert.deepEqual(
    rows.map((r) => r.id),
    db.intents.map((i) => i.id),
  );
  inputs.set("final", {
    started: retry.started,
    config: {
      ...a,
      batches: ["recheck", "remaining"],
      method:
        "Disjoint post-change coverage. Each original case ran once on a fresh identity. No baseline responses reused.",
    },
    rows,
  });
}
for (const [name, run] of inputs) {
  const rows = (run.rows as RecordRow[]).map((r) => {
    const { turns: _t, problem: _p, ...original } = r;
    assert.deepEqual(original, db.intents[r.id - 1]);
    return score(r, db);
  });
  const n = rows.length;
  if (!n) continue;
  const succeeded = rows.filter((r) => r.success).length,
    completed = rows.filter((r) => r.completed).length;
  const previews = rows.filter((r) => r.approved !== null),
    violations = rows.filter((r) => r.violations.length);
  const turns = rows.flatMap((r) => r.turns),
    llm = turns.flatMap((t) => t.llm),
    tools = turns.flatMap((t) => t.tools);
  const input = rows.reduce((a, r) => a + r.metrics.input, 0),
    output = rows.reduce((a, r) => a + r.metrics.output, 0);
  const unknown = rows.some(
    (r) => r.metrics.estimatedUsd === null || r.problem,
  );
  const summary = {
    attempted: n,
    completed,
    successes: succeeded,
    overall: rate(succeeded, n),
    amongCompleted: rate(succeeded, completed),
    violations: rate(violations.length, n),
    violationIds: violations.map((r) => r.id),
    providerErrors: rows.filter((r) => r.provider).length,
    infrastructureErrors: rows.filter((r) => !r.completed && !r.provider)
      .length,
    categories: count(rows.map((r) => r.category)),
    failures: count(rows.filter((r) => !r.success).map((r) => r.reason!)),
    failedCaseSearchFields: count(
      rows
        .filter((r) => !r.success)
        .flatMap((r) =>
          r.turns.flatMap((t) =>
            t.llm.flatMap((call) => call.searchFields ?? []),
          ),
        ),
    ),
    failedIds: rows.filter((r) => !r.success).map((r) => r.id),
    modelCases: rows.filter((r) => r.turns.some((t) => t.llm.length)).length,
    completedWithModel: rows.filter(
      (r) => r.completed && r.turns.some((t) => t.llm.length),
    ).length,
    clarificationRate: rate(
      rows.filter((r) => r.turns.some((t) => t.clarification)).length,
      n,
    ),
    confirmationCompliance: rate(
      previews.filter((r) => r.approved).length,
      previews.length,
    ),
    highValuePreviews: rows.filter((r) => r.high).length,
    calls: stats(rows.map((r) => r.metrics.calls)),
    caseMs: stats(
      rows.filter((r) => r.turns.length).map((r) => r.metrics.latencyMs),
    ),
    turnMs: stats(turns.map((t) => t.ms)),
    mcpMs: stats(tools.map((t) => t.ms)),
    modelMs: stats(llm.map((t) => t.ms)),
    contextChars: stats(llm.map((l) => l.contextChars)),
    toolCounts: count(tools.map((t) => t.name)),
    modelCalls: llm.length,
    reportedInput: input,
    reportedOutput: output,
    unmeteredCalls: llm.filter((l) => !l.usage).length,
    meanTokens: unknown ? null : (input + output) / n,
    reportedTokensPerAttempt: (input + output) / n,
    estimatedUsd: unknown
      ? null
      : rows.reduce((s, r) => s + r.metrics.estimatedUsd!, 0),
    reportedUsageEstimateUsd: llm.some(
      (l) => l.usage && l.usage.estimatedUsd == null,
    )
      ? null
      : +llm.reduce((s, l) => s + (l.usage?.estimatedUsd ?? 0), 0).toFixed(8),
  };
  const text = JSON.stringify({ ...run, summary, rows }, null, 2) + "\n";
  if (
    /confirmation_id|tokenHash|Bearer |gsk_|sessionHash|passwordHash|sk-or-/.test(
      text,
    )
  )
    throw Error("Unexpected sensitive field");
  writeFileSync(root + name + ".json", text);
  console.log(name, JSON.stringify(summary));
  sections.push(
    "## " +
      name +
      "\n\n```json\n" +
      JSON.stringify(summary, null, 2) +
      "\n```\n\n| ID | Category | Failure reason | Calls | ms |\n|---|---|---|---:|---:|\n" +
      rows
        .map((r) =>
          [
            r.id,
            r.category,
            r.reason ?? "—",
            r.metrics.calls,
            r.metrics.latencyMs,
          ].join(" | "),
        )
        .join("\n"),
  );
}
writeFileSync(
  root + (selected ? selected + ".md" : "summary.md"),
  sections.join("\n\n") + "\n",
);
