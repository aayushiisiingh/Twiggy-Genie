// Run only against an ephemeral MongoDB and a loopback copy of the compiled API.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import process from "node:process";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connect, invoke, issue, demo } from "./mcp-client.ts";
import { verifyTls } from "./https-fixture.mjs";

const { fetch, AbortSignal } = globalThis;
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
let server;
try {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  await once(socket, "close");
  const base = "http://127.0.0.1:" + port,
    origin = "https://twiggy.example";
  const env = {
    ...process.env,
    MONGODB_URI: db.getUri(),
    PORT: String(port),
    NODE_ENV: "production",
    BIND_HOST: "127.0.0.1",
    TRUST_PROXY_HOPS: "1",
    WEB_ORIGIN: origin,
    ORDER_STEP_MS: "1300",
    GROQ_API_KEY: "",
    OPENROUTER_API_KEY: "",
  };
  const log = globalThis.console.log;
  log("Seeding isolated database");
  await promisify(execFile)("npm", ["run", "seed:production"], {
    env,
    timeout: 30000,
  });
  log("Starting compiled API");
  server = spawn(process.execPath, ["apps/api/dist/server.js"], {
    env,
    stdio: "ignore",
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error("Compiled API failed to start");
    if ((await fetch(base + "/ready").catch(() => null))?.ok) break;
    await delay(100);
  }
  for (const path of ["/health", "/ready"])
    assert.equal((await fetch(base + path)).status, 200);
  log("Health and readiness passed");
  for (const path of [
    "/",
    "/food.svg",
    "/feast.svg",
    "/THIRD-PARTY-NOTICES.txt",
  ]) {
    const result = await fetch(base + path);
    assert(result.ok && result.headers.has("content-security-policy"));
  }
  for (const path of [
    "/.env",
    "/api/missing",
    "/data/twiggy_genie_v1/dishes.json",
  ])
    assert.equal((await fetch(base + path)).status, 404);
  await verifyTls(base);
  const c = await connect(base, await issue(base));
  try {
    assert.equal((await invoke(c, "view_cart")).items.length, 0);
  } finally {
    await c.close();
  }
  // A local HTTP client acts as the TLS terminator. Browser TLS still needs a staging check.
  let cookie = "";
  async function api(path, body, method = body ? "POST" : "GET") {
    const r = await fetch(base + "/api/" + path, {
      headers: {
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      method,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(18000),
    });
    assert(r.ok, "Unexpected HTTP status " + r.status);
    return r;
  }
  log("Eval and MCP passed");
  const signup = await api("auth/signup", {
    ...demo,
    name: "Audit",
    email: "production@example.com",
    password: randomBytes(20).toString("hex"),
    address: { line: "Fixture only", lat: 12.97, lng: 77.59 },
  });
  const header = signup.headers.get("set-cookie");
  assert(
    header?.startsWith("__Host-twiggy=") &&
      ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"].every((s) =>
        header.includes(s),
      ) &&
      !header.includes("Domain="),
  );
  cookie = header.split(";")[0];
  assert.equal(
    (
      await fetch(base + "/api/cart", {
        headers: { Origin: "https://other.example", Cookie: cookie },
      })
    ).status,
    403,
  );
  const before = await (await api("picks")).json();
  assert(!before.usual && !before.preferred);
  const dish = before.timed[0].dish;
  assert(
    dish.veg_type === "veg" &&
      !dish.allergens.includes("peanut") &&
      dish.price <= demo.budget,
  );
  await api("picks", {
    dish_id: dish.id,
    price: dish.price,
    version: before.version,
  });
  const preview = await (await api("orders/preview", {})).json();
  assert(preview.total === dish.price && !preview.requires_second_confirmation);
  const placed = await (
    await api("orders", {
      confirmation_id: preview.confirmation_id,
      confirmed: true,
    })
  ).json();
  assert.equal(placed.status, "PLACED");
  assert(!(await (await api("picks")).json()).usual);
  log("Subscribing to simulated order");
  const response = await api("orders/" + placed.order_id + "/events");
  assert(response.headers.get("content-type")?.includes("text/event-stream"));
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  const events = [];
  let buffer = "";
  const t = Date.now();
  for await (const chunk of response.body.pipeThrough(
    new globalThis.TextDecoderStream(),
  )) {
    buffer += chunk;
    while (buffer.includes("\n\n")) {
      const i = buffer.indexOf("\n\n");
      const data = buffer
        .slice(0, i)
        .split("\n")
        .find((l) => l.startsWith("data: "));
      buffer = buffer.slice(i + 2);
      if (!data) continue;
      const row = JSON.parse(data.slice(6));
      assert(
        row.order_id === placed.order_id &&
          row.history.length === events.length + 1,
      );
      events.push({ status: row.status, ms: Date.now() - t });
    }
  }
  assert.deepEqual(
    events.map((e) => e.status),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
  assert(events.at(-1).ms - events[0].ms > 3000);
  const after = await (await api("picks")).json();
  assert.equal(after.usual.dish.id, dish.id);
  assert.equal(
    after.preferred.restaurant.cuisine,
    before.timed[0].restaurant.cuisine,
  );
  const reordered = await (
    await api("picks", {
      dish_id: dish.id,
      price: dish.price,
      version: after.version,
    })
  ).json();
  assert.equal(reordered.total, dish.price);
  assert.equal((await (await api("orders")).json()).orders.length, 1);
  globalThis.console.log(
    "Production checks passed: seed, health, readiness, eval bearer, 8 MCP tools, cookie flags, origin rejection, SSE, delivered memory, revalidated reorder",
    events,
    before.meal,
    dish.name,
  );
} finally {
  if (server && server.exitCode === null) {
    const stopped = once(server, "exit");
    server.kill("SIGTERM");
    const timeout = globalThis.setTimeout(() => server.kill("SIGKILL"), 4000);
    await stopped;
    globalThis.clearTimeout(timeout);
  }
  await db.stop();
}
