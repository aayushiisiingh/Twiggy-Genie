import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MongoMemoryServer } from "mongodb-memory-server-core";
const db = await MongoMemoryServer.create();
try {
  for (const first of [true, false]) {
    // Keep the event loop free to drain mongod output during both CLI runs.
    const { stdout } = await promisify(execFile)(
      "npm",
      ["run", "--silent", "seed"],
      {
        env: { ...process.env, MONGODB_URI: db.getUri("verification") },
        encoding: "utf8",
        timeout: 60000,
      },
    );
    const result = JSON.parse(stdout);
    console.log(result);
    assert.deepEqual(result, {
      restaurants: { verified: 120, written: first ? 120 : 0 },
      dishes: { verified: 3000, written: first ? 3000 : 0 },
    });
  }
} finally {
  await db.stop();
}
