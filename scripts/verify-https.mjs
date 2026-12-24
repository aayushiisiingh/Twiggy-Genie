// Only use on an authorized Twiggy test deployment. Never follow redirects with credentials.
import { parseArgs } from "node:util";
import process from "node:process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  registerReviewer,
  verifyGeniePreview,
} from "../apps/web/preview-check.mjs";
import {
  demo,
  issue,
  connect,
  invoke,
  verify,
} from "../apps/api/test/mcp-client.ts";
const { fetch, AbortSignal, URL, console } = globalThis;
let step =
  "arguments (use --base=https://HOST and at most one of --browser or --approve-simulation)";

async function browserCheck(base) {
  step = "starting Chrome";
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    step = "incognito landing page";
    const context = await browser.newContext({ serviceWorkers: "block" });
    assert.equal((await context.cookies()).length, 0);
    await context.route("**/*", (route) => {
      const request = route.request();
      return new URL(request.url()).origin === base && !request.redirectedFrom()
        ? route.continue()
        : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const landing = await page.goto(base + "/");
    assert(
      landing?.ok() &&
        !landing.request().redirectedFrom() &&
        page.url() === base + "/",
    );
    await page.getByText("Your cravings,", { exact: false }).first().waitFor();
    const request = (path, method = "GET") =>
      context.request.fetch(base + "/api/" + path, {
        method,
        maxRedirects: 0,
        timeout: 20000,
        ...(method === "POST" ? { data: {}, headers: { Origin: base } } : {}),
      });
    assert.equal((await request("auth/session")).status(), 401);
    step = "disposable signup and secure session";
    await registerReviewer(page, randomUUID() + "@example.com", randomUUID());
    const cookie = (await context.cookies(base)).find(
      (c) => c.name === "__Host-twiggy",
    );
    assert(
      cookie?.secure &&
        cookie.httpOnly &&
        cookie.sameSite === "Strict" &&
        cookie.path === "/",
    );
    assert.equal((await request("auth/session")).status(), 200);
    try {
      step = "live Genie usage, tool sequence and visible preview";
      page.setDefaultTimeout(75000);
      let deadline;
      try {
        await Promise.race([
          verifyGeniePreview(page, true),
          new Promise((_, reject) => {
            deadline = globalThis.setTimeout(
              () => reject(new Error("Preview timed out")),
              90000,
            );
          }),
        ]);
      } finally {
        globalThis.clearTimeout(deadline);
      }
      step = "order history after preview";
      const history = await request("orders");
      assert(history.ok() && (await history.json()).orders.length === 0);
      step = "logout and session revocation";
    } finally {
      assert.equal((await request("auth/logout", "POST")).status(), 204);
      assert.equal((await request("auth/session")).status(), 401);
    }
    console.log(
      "Fresh Chrome context, secure session, metered Genie, preview and logout passed. No order placed.",
    );
  } finally {
    await browser.close();
  }
}
try {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      browser: { type: "boolean" },
      "approve-simulation": { type: "boolean" },
    },
  });
  assert(!(values.browser && values["approve-simulation"]));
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
  if (values.browser) await browserCheck(base);
} catch {
  console.error(
    "HTTPS verification failed at " + step + ". No response contents logged.",
  );
  process.exitCode = 1;
}
