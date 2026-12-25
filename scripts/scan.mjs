// Offline challenge evidence checks. Does not print credentials or inspect external accounts.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import manifest from "./dataset.json" with { type: "json" };
import process from "node:process";

const log = globalThis.console.log;
const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 256 * 1024 * 1024 });
const files = git(
  "ls-files",
  "--cached",
  "--others",
  "--exclude-standard",
  "-z",
)
  .toString()
  .split("\0")
  .filter(Boolean);
const blocked =
  /(?:^|\/)(?:\.env(?:\.(?!example$).*)?|[^/]+\.zip)$|^(?:data\/|docs\/screenshots\/|\.local-assets\/|evals\/results\/(?!\.gitkeep$)|apps\/web\/public\/.*\.(?:jpe?g|png|webp)$)/i;
const sourceHashes = new Set([
  manifest.sha256,
  ...Object.values(manifest.files),
]);
const privateStorage =
  /(?:^|\/)(?:node_modules|mongo-data|dump)\/|(?:^|\/)(?:WiredTiger[^/]*|mongod\.lock|[^/]+\.(?:wt|bson|sqlite[^/]*|db))$/i;
const tracked = git("ls-files", "-z").toString().split("\0").filter(Boolean);
const prior = git("log", "--all", "--reflog", "--name-only", "--format=")
  .toString()
  .split("\n")
  .filter(Boolean);
log("Tracked files", tracked.length);
for (const filename of [...files, ...prior]) {
  if (blocked.test(filename) || privateStorage.test(filename))
    throw Error(
      "Private path in publication candidates or history: " + filename,
    );
}
const sensitive =
  /(?:gsk_[A-Za-z0-9_-]{24,}|sk-(?:or-|proj-)?[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|mongodb(?:\+srv)?:\/\/[^\s/:]+:[^\s/]+@|Bearer [A-Za-z0-9_-]{43,})/i;
// Check for copies of configured secrets too, without reporting their contents.
const configured = ["GROQ_API_KEY", "OPENROUTER_API_KEY", "MONGODB_URI"]
  .map((k) => process.env[k])
  .filter(
    (v) =>
      v && v.length > 12 && !/^mongodb:\/\/(127\.0\.0\.1|localhost)/.test(v),
  );
const hits = [];
function scan(label, data) {
  if (
    sensitive.test(data.toString("latin1")) ||
    configured.some((v) => data.includes(v))
  )
    hits.push(label);
}
for (const path of files) {
  if (!existsSync(path)) continue; // staged versions still scanned as Git objects
  const bytes = readFileSync(path);
  if (sourceHashes.has(createHash("sha256").update(bytes).digest("hex")))
    throw Error("Restricted source in publication candidate: " + path);
  scan(path, bytes);
}
const dist = "apps/web/dist";
if (existsSync(dist)) {
  const built = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  for (const path of built) scan(path, readFileSync(path));
  log("Built web files checked", built.length);
}
const types = {};
// Secrets are scanned in every object. For restricted inputs distinguish
// publishable history and the index from local, unreferenced editor snapshots.
const publishedOrStaged = new Set(
  git(
    "rev-list",
    "--objects",
    "--no-object-names",
    "--all",
    "--reflog",
    "--indexed-objects",
  )
    .toString()
    .trim()
    .split("\n"),
);
let localOnly = 0;
const objects = git("cat-file", "--batch-all-objects", "--batch");
let pos = 0;
while (pos < objects.length) {
  const n = objects.indexOf(10, pos);
  const [hash, type, size] = objects.toString("ascii", pos, n).split(" ");
  pos = n + 1;
  types[type] = (types[type] ?? 0) + 1;
  const bytes = objects.subarray(pos, pos + Number(size));
  if (
    type === "blob" &&
    sourceHashes.has(createHash("sha256").update(bytes).digest("hex"))
  ) {
    if (publishedOrStaged.has(hash))
      throw Error("Restricted dataset found in Git history or index");
    localOnly++;
  }
  scan(hash, bytes);
  pos += Number(size) + 1;
}
if (localOnly)
  log("Restricted blobs outside history and index (local only)", localOnly);
log(
  "Git candidate files",
  files.length,
  "objects",
  types,
  "reachable commits",
  git("rev-list", "--all", "--reflog", "--count").toString().trim(),
  "potential matches",
  hits.length,
);
if (hits.length) {
  log("Review paths/object IDs only", hits);
  process.exitCode = 1;
}
