// Only use on an authorized Twiggy test deployment. Never follow redirects with credentials.
import { parseArgs } from "node:util";
import process from "node:process";
import assert from "node:assert/strict";
import {
  demo,
  issue,
  connect,
  invoke,
  verify,
} from "../apps/api/test/mcp-client.ts";
const { fetch, AbortSignal, URL, console } = globalThis;
let step =
  "arguments (expected --base=https://HOST and optional --approve-simulation)";
try {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      "approve-simulation": { type: "boolean" },
    },
  });
  const url = new URL(values.base);
  assert(
    url.protocol === "https:" &&
      [url.origin, url.origin + "/"].includes(values.base),
  );
  assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0");
  const base = url.origin;
  const request = (path, method = "GET") =>
    fetch(base + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
  step = "web bundle";
  const page = await request("/");
  assert(page.ok && (await page.text()).includes('id="root"'));
  for (const [path, status] of [
    ["/health", "ok"],
    ["/ready", "ready"],
  ]) {
    step = path;
    const result = await request(path);
    assert(result.ok && (await result.json()).status === status);
  }
  step = "unauthenticated MCP";
  assert.equal((await request("/mcp", "POST")).status, 401);
  const tokens = new Set();
  for (const diet of ["veg", "veg", "jain", "eggetarian", "nonveg"]) {
    step = diet + " evaluator contract";
    const token = await issue(base, { ...demo, diet });
    assert(!tokens.has(token));
    tokens.add(token);
    const client = await connect(base, token);
    try {
      assert.equal((await invoke(client, "view_cart")).items.length, 0);
      assert.equal(
        (await invoke(client, "get_menu", { restaurant_id: "R001" }))
          .restaurant_id,
        "R001",
      );
      if (tokens.size === 1)
        assert.equal(
          (await invoke(client, "add_to_cart", { dish_id: "D0001" })).total,
          343,
        );
    } finally {
      await client.close();
    }
  }
  console.log(
    "HTTPS, UI, health, readiness, MCP auth, four diets and fresh carts passed.",
  );
  step =
    "fixture checkout (reconcile before retrying if placement was enabled)";
  await verify(base, values["approve-simulation"] === true);
} catch {
  console.error(
    "HTTPS verification failed at " + step + ". No response contents logged.",
  );
  process.exitCode = 1;
}
