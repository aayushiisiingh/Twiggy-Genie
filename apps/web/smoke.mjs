import { chromium } from "playwright-core";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { createServer } from "vite";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath, URL } from "node:url";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { seedCatalog } from "../api/src/catalog.ts";
import { connect, invoke } from "../api/test/mcp-client.ts";
import { simulator } from "../api/src/orders.ts";
import { Order } from "../api/src/models.ts";
import { app } from "../api/src/app.ts";

const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
let browser, web, api;
try {
  await mongoose.connect(db.getUri());
  await seedCatalog();
  // Deterministic model substitute. All commerce calls use real HTTP and MongoDB.
  const script = [
    { name: "search_restaurants", args: { dish_name: "Chilli Paneer" } },
    { name: "get_menu", args: { restaurant_id: "R003" } },
    { name: "add_to_cart", args: { dish_id: "D0053", quantity: 1 } },
  ];
  const live = globalThis.process.argv.includes("--live");
  if (!live) app.locals.genieProvider = async () => script.shift();
  api = app.listen(0, "127.0.0.1");
  await once(api, "listening");
  const target = "http://127.0.0.1:" + api.address().port;
  web = await createServer({
    root: fileURLToPath(new URL(".", import.meta.url)),
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        "/mcp": target,
        "/api": target,
        "/health": target,
        "/ready": target,
      },
    },
  });
  await web.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 980 },
  });
  const size = async (width, height = 900) =>
    page.setViewportSize({ width, height });
  const fit = async () =>
    assert(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    );
  const snap = async (name) => {
    await page.evaluate(() => globalThis.document.fonts.ready);
    await page.mouse.move(0, 0);
    await fit();
    if (await page.locator(".review").count()) {
      assert(
        await page
          .locator(".review")
          .evaluate(
            (node) =>
              node.getBoundingClientRect().top >=
              node.parentElement.getBoundingClientRect().top - 1,
          ),
      );
    }
    await page.screenshot({
      path: "/tmp/twiggy-" + name + ".jpg",
      animations: "disabled",
      quality: 88,
    });
  };
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, "webkitSpeechRecognition", {
      value: undefined,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, "SpeechRecognition", {
      value: undefined,
      writable: true,
      configurable: true,
    });
  });
  page.setDefaultTimeout(10000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const fill = (key, v) => page.locator("input[name=" + key + "]").fill(v);
  const password = randomBytes(24).toString("hex");
  const email = "browser@example.com";
  await page.goto("http://127.0.0.1:5173");
  await page.getByText("Your cravings,", { exact: false }).first().waitFor();
  await snap("landing");
  await size(375, 812);
  await snap("mobile");
  await click("Sign up");
  await fill("name", "Asha");
  await fill("email", email);
  await fill("password", password);
  await click("Continue");
  await fill("line", "1 Main Road");
  await page.selectOption("select[name=city]", "Delhi");
  await fill("lat", "28.61");
  await fill("lng", "77.20");
  await page.selectOption("select[name=diet]", "veg");
  await fill("budget", "500");
  await page.check("input[value=peanut]");
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await click("Create account");
  await page.getByLabel("Message Genie").waitFor();
  await page.locator(".ideas .dish").first().waitFor();
  await size(1440, 960);
  await snap("welcome");
  await size(375, 812);
  await click("Voice");
  await page.getByText(/Voice input unavailable/).waitFor();
  await page.evaluate(() => {
    globalThis.SpeechRecognition = class {
      start() {
        globalThis.endSpeech = () => {
          this.onresult({ results: [[{ transcript: "yes" }]] });
          this.onend();
        };
      }
      stop() {
        globalThis.endSpeech();
      }
      abort() {}
    };
  });
  await page.getByLabel("Speech language").selectOption("hi-IN");
  await click("Voice");
  await click("Stop recording");
  assert.equal(await page.getByLabel("Message Genie").inputValue(), "yes");
  assert.equal(await Order.countDocuments(), 0);
  await page.getByLabel("Speech language").selectOption("en-IN");
  await page
    .getByLabel("Message Genie")
    .fill(
      live
        ? "Add one Chilli Paneer from Royal Point 3"
        : "Add one Chilli Paneer",
    );
  const chat = page.waitForResponse((r) => r.url().endsWith("/api/genie/turn"));
  await page.getByRole("button", { name: "Send" }).click();
  const response = await chat;
  assert(response.headers()["content-type"].includes("ndjson"));
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const calls = events
    .filter((e) => e.type === "tool_start")
    .map((e) => e.name);
  assert.deepEqual(calls, [
    "view_cart",
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "preview_order",
  ]);
  assert(
    events.some(
      (e) =>
        e.type === "order_preview" && e.preview.items[0]?.dish_id === "D0053",
    ),
  );
  if (live)
    assert(
      events.some(
        (e) => e.type === "usage" && e.usage.input > 0 && e.usage.output > 0,
      ),
    );
  globalThis.console.log(live ? "Live provider" : "Scripted provider", calls);
  await page.getByRole("button", { name: "Confirm order · ₹184" }).waitFor();
  await click("Voice");
  await click("Stop recording");
  assert.equal(await page.getByLabel("Message Genie").inputValue(), "yes");
  assert.equal(await Order.countDocuments(), 0);
  await page.getByLabel("Message Genie").fill("");
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await page
    .getByText(/tool calls/)
    .first()
    .click();
  await page
    .getByText(/Check menu/)
    .first()
    .waitFor();
  await page.reload();
  await page.getByText("Review your order").waitFor();
  await page.evaluate(() => {
    globalThis.SpeechRecognition = class {
      start() {
        this.onerror({ error: "not-allowed" });
        globalThis.queueMicrotask(() => this.onend());
      }
      abort() {}
    };
    Object.defineProperty(globalThis, "speechSynthesis", {
      value: {
        cancel() {
          globalThis.muted = true;
        },
        speak(value) {
          globalThis.muted = false;
          globalThis.spoken = value.text;
        },
      },
      configurable: true,
    });
  });
  await click("Voice");
  await page.getByText(/Microphone permission denied/).waitFor();
  await page.getByLabel("Message Genie").fill("Keep this draft");
  await page.evaluate(() => {
    globalThis.SpeechRecognition = class {
      start() {
        this.onresult({
          results: [{ isFinal: false, 0: { transcript: "yes" } }],
        });
        this.onend();
      }
      abort() {}
    };
  });
  await click("Voice");
  await page.getByText(/No transcript received/).waitFor();
  assert.equal(
    await page.getByLabel("Message Genie").inputValue(),
    "Keep this draft",
  );
  assert.equal(await Order.countDocuments(), 0);
  await page.getByLabel("Message Genie").fill("");
  await click("Read aloud");
  await page.waitForFunction(() => globalThis.spoken?.includes("₹184"));
  await click("Mute");
  await page.waitForFunction(() => globalThis.muted);
  await page.reload();
  await page.getByText("Review your order").waitFor();
  await snap("review-mobile");
  await click("Cart · ₹184");
  await snap("cart-mobile");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await size(820, 1024);
  await snap("tablet");
  await size(1440, 960);
  await snap("checkout");
  await click("Increase Chilli Paneer");
  await page.getByText("₹368", { exact: true }).first().waitFor();
  await page.getByText("Review your order").waitFor({ state: "hidden" });
  await click("Decrease Chilli Paneer");
  await page.getByText("₹184", { exact: true }).first().waitFor();
  await click("Review order");
  await click("Confirm order · ₹184");
  await page.getByText("PLACED", { exact: true }).waitFor();
  await click("Track order");
  await page.getByText("Your order · PLACED.").waitFor();
  const row = await Order.findOne().orFail();
  let now = row.nextAt.getTime();
  const worker = simulator(() => new Date(now));
  for (const status of [
    "ACCEPTED",
    "PREPARING",
    "OUT FOR DELIVERY",
    "DELIVERED",
  ]) {
    await worker.tick();
    await page.getByText(status, { exact: true }).first().waitFor();
    now += 30000;
  }
  await click("Orders");
  await page.getByText("DELIVERED", { exact: true }).waitFor();
  await snap("orders");
  await click("Genie");
  await page.getByText("Reorder", { exact: true }).waitFor();
  await click("Discover");
  await page.locator(".restaurants button").first().waitFor();
  await snap("discover");
  await page.locator(".restaurants button").first().click();
  await page
    .locator(".dish")
    .first()
    .getByRole("button", { name: "Add" })
    .click();
  await page.getByText("Review order", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: /^Remove / })
    .first()
    .click();
  await page.getByText("Your cart is empty", { exact: true }).waitFor();
  await click("Profile");
  await fill("budget", "400");
  await click("Save changes");
  await page.getByText("Profile saved.").waitFor();
  await click("Log out");
  await page.setViewportSize({ width: 1280, height: 900 });
  await fill("email", email);
  await fill("password", password);
  await click("Log in");
  await page.getByLabel("Message Genie").waitFor();
  await click("Profile");
  await page.getByText("Your profile", { exact: true }).waitFor();
  assert.equal(await page.inputValue("input[name=budget]"), "400");
  assert(await page.isChecked("input[value=peanut]"));
  await fill("budget", "5000");
  await click("Save changes");
  await page.getByText("Profile saved.").waitFor();
  await click("MCP");
  await snap("settings");
  page.on("dialog", (d) => d.accept());
  await click("Generate or rotate");
  await click("Reveal token");
  await click("Hide token");
  await click("Revoke");
  await page.getByText("Token revoked.").waitFor();
  await click("Genie");
  await page.getByText("Reorder", { exact: true }).waitFor();
  await snap("chat");
  await click("Reorder");
  await page.getByText("Review order", { exact: true }).waitFor();
  const { token } = await (
    await page.request.post("http://127.0.0.1:5173/api/auth/mcp-token", {
      data: {},
    })
  ).json();
  const client = await connect("http://127.0.0.1:5173", token);
  try {
    const updated = await invoke(client, "add_to_cart", {
      op: "set",
      dish_id: "D0053",
      quantity: 11,
    });
    assert.equal(updated.total, 2024);
  } finally {
    await client.close();
  }
  await page.getByText("₹2024", { exact: true }).first().waitFor();
  await click("Review order");
  await click("Confirm order · ₹2024");
  await page.getByText("Second confirmation required").waitFor();
  await snap("high");
  assert.equal(await Order.countDocuments(), 1);
  await click("Acknowledge · ₹2024");
  await page.getByText("PLACED", { exact: true }).first().waitFor();
  assert.equal(await Order.countDocuments(), 2);
  await click("Log out");
  assert.deepEqual(errors, []);
  globalThis.console.log(
    "Chrome desktop/tablet/mobile, mocked speech, real MCP edits, approvals, SSE, memory, profile and token controls passed",
  );
} catch (e) {
  if (browser?.contexts()[0]?.pages()[0])
    await browser
      .contexts()[0]
      .pages()[0]
      .screenshot({
        path: "/tmp/twiggy-fail.jpg",
        mask: [browser.contexts()[0].pages()[0].locator("code,input,textarea")],
      });
  throw e;
} finally {
  await browser?.close();
  await web?.close();
  api?.close();
  await mongoose.disconnect();
  await db.stop();
}
