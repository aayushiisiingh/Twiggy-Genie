import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import { once } from "node:events";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { issue, verify } from "./mcp-client.js";
import { app } from "../src/app.js";
import { seedCatalog } from "../src/catalog.js";

async function inspector(base: string) {
  const dir = mkdtempSync(join(tmpdir(), "twiggy-inspector-"));
  try {
    const config = join(dir, "config.json");
    const token = await issue(base);
    writeFileSync(
      config,
      JSON.stringify({
        mcpServers: {
          twiggy: {
            type: "http",
            url: base + "/mcp",
            headers: { Authorization: "Bearer " + token },
          },
        },
      }),
      { mode: 0o600 },
    );
    for (const method of ["tools/list", "tools/call"]) {
      const args = [
        "--yes",
        "@modelcontextprotocol/inspector@2.20.0",
        "--cli",
        "--config",
        config,
        "--server",
        "twiggy",
        "--method",
        method,
      ];
      if (method === "tools/call")
        args.push(
          "--tool-name",
          "get_menu",
          "--tool-arg",
          "restaurant_id=R001",
        );
      const child = spawn("npx", args, { stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      child.stdout.on("data", (data) => {
        output += data;
      });
      child.stderr.resume();
      const [status] = await once(child, "close");
      assert.equal(status, 0, "Inspector CLI failed");
      assert(
        output.includes(method === "tools/list" ? "place_order" : "D0001"),
      );
      console.log("Inspector CLI verified", method);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
// Optional independent mode exercises an already-running API with a fresh
// evaluator account. Never point this smoke test at a real ordering system.
const target = process.argv.find((arg) => arg.startsWith("--base="));
if (target) {
  const origin = new URL(target.slice("--base=".length));
  if (
    origin.protocol !== "https:" &&
    !["127.0.0.1", "localhost"].includes(origin.hostname)
  )
    throw new Error("HTTPS required outside loopback");
  await verify(origin.origin, process.argv.includes("--approve-simulation"));
  if (process.argv.includes("--inspector")) await inspector(origin.origin);
} else {
  const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const server = app.listen(0, "127.0.0.1");
  try {
    if (!server.listening) await once(server, "listening");
    await mongoose.connect(db.getUri());
    await Promise.all(
      mongoose.modelNames().map((n) => mongoose.model(n).init()),
    );
    await seedCatalog();
    const address = server.address();
    assert(address && typeof address === "object");
    const base = "http://127.0.0.1:" + address.port;
    await verify(base, true);
    if (process.argv.includes("--inspector")) await inspector(base);
  } finally {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  }
}
