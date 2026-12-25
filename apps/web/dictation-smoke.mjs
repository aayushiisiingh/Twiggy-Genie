// Real macOS speech, Chrome capture and Groq Whisper. No physical microphone.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { chromium } from "playwright-core";
import { app } from "../api/src/app.ts";
import { Order, Message } from "../api/src/models.ts";
import { seedCatalog } from "../api/src/catalog.ts";

const samples = [
  [
    "en-IN",
    "Rishi",
    "I would like to order one masala dosa for dinner please.",
    [/masala/i, /dosa|dosha/i, /dinner/i],
  ],
  [
    "hi-IN",
    "Lekha",
    "मुझे खाने के लिए एक मसाला डोसा चाहिए।",
    [/मसाला/, /डोसा|दोसा/, /चाहिए/],
  ],
  [
    "hinglish",
    "Lekha",
    "भाई, एक मसाला डोसा ऑर्डर कर दो प्लीज़।",
    [
      /भाई|bhai/i,
      /मसाला|masala/i,
      /डोसा|दोसा|dos[ah]/i,
      /ऑर्डर|आर्डर|order/i,
      /कर दो|kar do/i,
    ],
  ],
];
assert(globalThis.process.env.GROQ_API_KEY, "Configure a server-side Groq key");
const dir = mkdtempSync(join(tmpdir(), "twiggy-voice-"));
const origin = "http://127.0.0.1:5173";
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
let api;
try {
  await mongoose.connect(db.getUri());
  await seedCatalog();
  app.use(express.static(fileURLToPath(new URL("./dist", import.meta.url))));
  api = app.listen(5173, "127.0.0.1");
  await once(api, "listening");
  for (const [locale, voice, phrase, expected] of samples) {
    const wav = join(dir, locale + ".wav");
    execFileSync("say", [
      "-v",
      voice,
      "-r",
      "145",
      "-o",
      wav,
      "--file-format=WAVE",
      "--data-format=LEI16@44100",
      "[[slnc 700]] " + phrase + " [[slnc 800]]",
    ]);
    const ms = Math.ceil(readFileSync(wav).length / 88.2) + 300;
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
      args: [
        "--use-fake-device-for-media-stream",
        "--use-file-for-fake-audio-capture=" + wav + "%noloop",
      ],
    });
    try {
      const page = await browser.newPage({
        permissions: ["microphone"],
        viewport: { width: 375, height: 812 },
      });
      page.setDefaultTimeout(30000);
      let turns = 0;
      page.on("request", (r) => {
        if (r.url().endsWith("/api/genie/turn")) turns++;
      });
      const signup = await page.request.post(origin + "/api/auth/signup", {
        data: {
          name: "Voice test",
          email: randomUUID() + "@example.com",
          password: randomUUID(),
          city: "Bengaluru",
          diet: "veg",
          allergens: ["peanut"],
          budget: 500,
          address: { line: "Test address", lat: 12.9716, lng: 77.5946 },
        },
      });
      assert.equal(signup.status(), 201);
      const messagesBefore = await Message.countDocuments();
      await page.goto(origin);
      await page.getByLabel("Voice service").selectOption("groq");
      await page.getByLabel("Speech language").selectOption(locale);
      const click = (name) =>
        page.getByRole("button", { name, exact: true }).click();
      const input = page.getByLabel("Message Genie");
      await click("Voice");
      await page.getByText("● Recording…").waitFor();
      assert(
        await page
          .getByRole("button", { name: "Send", exact: true })
          .isDisabled(),
      );
      await page.waitForTimeout(ms);
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) => r.url() === origin + "/api/genie/transcribe/" + locale,
        ),
        click("Stop recording"),
      ]);
      await page.waitForFunction(
        () => !globalThis.document.querySelector("textarea").disabled,
      );
      const text = await input.inputValue();
      const ok = expected.every((r) => r.test(text));
      globalThis.console.log(locale, response.status(), {
        matched: ok,
        characters: text.length,
        turns,
      });
      assert.equal(turns, 0);
      assert.equal(await Order.countDocuments(), 0);
      assert.equal(await Message.countDocuments(), messagesBefore);
      assert(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
      );
      assert(response.ok() && ok);
      assert(await input.isEditable());
      await input.fill("Review first");
      await click("Voice");
      await page.getByText("● Recording…").waitFor();
      await click("Cancel voice");
      assert.equal(await input.inputValue(), "Review first");
      assert.equal(turns, 0);
      // Simulate the separate user action only for the verified test draft.
      await input.fill(text);
      const submit = async () => {
        const [turn] = await Promise.all([
          page.waitForResponse((r) => r.url().endsWith("/api/genie/turn")),
          click("Send"),
        ]);
        assert(turn.ok());
        const events = (await turn.text())
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const calls = events
          .filter((e) => e.type === "tool_start")
          .map((e) => e.name);
        globalThis.console.log(locale, calls, events.at(-1)?.state?.stage);
        assert(!calls.includes("place_order"));
        assert(!events.some((e) => e.type === "error"));
        return events;
      };
      let events = await submit();
      assert(events.some((e) => e.type === "usage" && e.usage.output > 0));
      if (events.at(-1)?.state?.stage === "DRAFT") {
        assert(
          events.some(
            (e) =>
              e.type === "selection" && /masala dosa/i.test(e.pick.dish.name),
          ),
        );
        assert(!events.some((e) => e.type === "order_preview"));
        await input.fill("yes");
        events = await submit();
      }
      const preview = events.find((e) => e.type === "order_preview")?.preview;
      assert.equal(events.at(-1)?.state?.stage, "AWAITING_CONFIRMATION");
      assert.equal(preview.items.length, 1);
      assert.equal(preview.items[0].quantity, 1);
      assert.match(preview.items[0].name, /masala dosa/i);
      assert(preview.total <= 500);
      await page.getByText("Review your order").waitFor();
      assert.equal(await Order.countDocuments(), 0);
      globalThis.console.log(
        locale,
        preview.items[0].name,
        preview.total,
        "zero orders",
      );
    } catch (err) {
      globalThis.console.error(locale, err.name, err.message.slice(0, 200));
      globalThis.process.exitCode = 1;
    } finally {
      await browser.close();
    }
  }
} finally {
  api?.close();
  await mongoose.disconnect();
  await db.stop();
  rmSync(dir, { recursive: true, force: true });
}
