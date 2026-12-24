import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Buffer } from "node:buffer";
import { unzipSync } from "fflate";
import manifest from "./dataset.json" with { type: "json" };
const { URL, fetch, AbortSignal } = globalThis;

const {
  values: { archive, verify },
} = parseArgs({
  options: { archive: { type: "string" }, verify: { type: "boolean" } },
});
const data = fileURLToPath(new URL("../data/", import.meta.url));
const folder = "twiggy_genie_v1";
const target = join(data, folder);
function check(label, bytes, expected) {
  if (!bytes || createHash("sha256").update(bytes).digest("hex") !== expected)
    throw Error("Checksum mismatch: " + label + ". No files replaced.");
}
function verifyLocal(dir) {
  for (const [name, hash] of Object.entries(manifest.files))
    check(name, readFileSync(join(dir, name)), hash);
}
async function download() {
  const response = await fetch(manifest.url, {
    redirect: "error",
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok || !response.body)
    throw Error("Dataset download HTTP " + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1024 * 1024) throw Error("Unexpected archive size");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
if (!verify) {
  const bytes = archive ? readFileSync(archive) : await download();
  // Authenticate the exact pinned archive before decompression. Only write fixed manifest names.
  check("original ZIP", bytes, manifest.sha256);
  const contents = unzipSync(bytes);
  if (Object.keys(contents).length !== Object.keys(manifest.files).length)
    throw Error("Unexpected archive contents");
  mkdirSync(data, { recursive: true });
  const stage = mkdtempSync(join(data, ".incoming-"));
  try {
    for (const [name, hash] of Object.entries(manifest.files)) {
      const content = contents[folder + "/" + name];
      check(name, content, hash);
      writeFileSync(join(stage, name), content, { flag: "wx" });
    }
    verifyLocal(stage);
    if (!existsSync(target)) renameSync(stage, target);
  } finally {
    rmSync(stage, { force: true, recursive: true });
  }
  globalThis.console.log("Verified original archive SHA-256", manifest.sha256);
}
verifyLocal(target);
globalThis.console.log(
  "Verified all six local source files. Existing files were preserved.",
);
