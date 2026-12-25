// Chrome's real speech implementations. Only the input device is virtual.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL, fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { chromium } from "playwright-core";
import { app } from "../api/src/app.ts";
import { Order } from "../api/src/models.ts";
import { seedCatalog } from "../api/src/catalog.ts";

const dir = mkdtempSync(join(tmpdir(), "twiggy-voice-"));
const wav = join(dir, "voice.wav");
const hindi = globalThis.process.argv.includes("--hindi");
const locale = hindi ? "hi-IN" : "en-IN";
const direct = globalThis.process.argv.includes("--track");
let api, db, browser;
try {
  execFileSync("say", [
    "-v",
    hindi ? "Lekha" : "Rishi",
    "-r",
    "145",
    "-o",
    wav,
    "--file-format=WAVE",
    "--data-format=LEI16@44100",
    hindi
      ? "[[slnc 1200]] मुझे खाने के लिए एक मसाला डोसा चाहिए। [[slnc 6500]]"
      : "[[slnc 1200]] I would like to order one masala dosa for dinner please. [[slnc 6500]]",
  ]);
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await seedCatalog();
  app.use(express.static(fileURLToPath(new URL("./dist", import.meta.url))));
  api = app.listen(5173, "127.0.0.1");
  await once(api, "listening");
  const origin = "http://127.0.0.1:5173";
  browser = await chromium.launch({
    channel: "chrome",
    headless: false,
    ignoreDefaultArgs: [
      "--disable-background-networking",
      "--disable-component-update",
    ],
    args: direct
      ? []
      : [
          "--use-fake-device-for-media-stream",
          "--use-file-for-fake-audio-capture=" + wav + "%noloop",
        ],
  });
  // Direct track mode denies physical microphone access.
  const page = await browser.newPage({
    permissions: direct ? [] : ["microphone"],
  });
  // Keep this suite on the native recognizer even when a Groq key is installed.
  await page.route("**/api/genie/voice", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  page.setDefaultTimeout(15000);
  const res = await page.request.post(origin + "/api/auth/signup", {
    data: {
      email: "voice@example.com",
      password: randomBytes(24).toString("hex"),
      name: "Voice test",
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      address: { line: "Test fixture", lat: 12.97, lng: 77.59 },
    },
  });
  assert.equal(res.status(), 201);
  await page.goto(origin);
  // The test uses a disposable browser profile, separate from normal Chrome.
  if (globalThis.process.argv.includes("--local")) {
    const status = await page.evaluate(async (lang) => {
      const engine =
        globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
      const options = { langs: [lang], processLocally: true };
      if (!engine?.install || !engine.available) return "unsupported";
      if ((await engine.available(options)) === "downloadable") {
        await Promise.race([
          engine.install(options),
          new Promise((resolve) => globalThis.setTimeout(resolve, 90000)),
        ]);
      }
      return engine.available(options);
    }, locale);
    globalThis.console.log("Temporary pack", locale, status);
    await page.reload();
  }
  const input = page.getByLabel("Message Genie");
  await page.getByLabel("Speech language").selectOption(locale);
  await input.fill(hindi ? "कुछ अच्छा" : "something nice");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Send");
  await page
    .getByText(
      hindi
        ? "Kya khana pasand karenge?"
        : "What dish or cuisine are you in the mood for?",
      { exact: true },
    )
    .first()
    .waitFor();
  globalThis.console.log(
    "Chrome",
    browser.version(),
    await page.evaluate(() => ({
      secure: globalThis.isSecureContext,
      recognizer: !!(
        globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
      ),
      voices: globalThis.speechSynthesis?.getVoices().length,
    })),
  );
  // Optional diagnostic: deliver the same PCM directly to the browser recognizer
  // through a real MediaStreamTrack, bypassing the virtual device driver.
  if (direct) {
    assert.equal(
      await page.evaluate(
        async () =>
          (await globalThis.navigator.permissions.query({ name: "microphone" }))
            .state,
      ),
      "denied",
    );
    const audio = await page.evaluate(async (base64) => {
      const context = new globalThis.AudioContext({ sampleRate: 16000 });
      const source = context.createBufferSource();
      const buffer = await context.decodeAudioData(
        Uint8Array.from(globalThis.atob(base64), (c) => c.charCodeAt(0)).buffer,
      );
      source.buffer = buffer;
      const output = context.createMediaStreamDestination();
      output.channelCount = 1;
      source.connect(output);
      globalThis.fixture = {
        context,
        source,
        track: output.stream.getAudioTracks()[0],
      };
      return {
        seconds: buffer.duration,
        peak: buffer
          .getChannelData(0)
          .reduce((max, v) => Math.max(max, Math.abs(v)), 0),
      };
    }, readFileSync(wav).toString("base64"));
    globalThis.console.log("Direct audio track", audio);
    assert(audio.peak > 0.01);
  }
  // Observe real start, result and completion events. Never synthesize results.
  await page.evaluate(() => {
    const synth = globalThis.speechSynthesis;
    const speech =
      globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
    const events = (globalThis.observed = []);
    function observe(obj, key, types) {
      const native = obj[key];
      obj[key] = function (...args) {
        const target = args[0] ?? this;
        if (target.processLocally) events.push("local");
        if (key === "speak") {
          let start;
          target.addEventListener("start", () => {
            start = globalThis.performance.now();
          });
          target.addEventListener("end", () => {
            globalThis.spokenMs = Math.round(
              globalThis.performance.now() - start,
            );
          });
        }
        for (const type of types)
          target.addEventListener(type, (e) =>
            events.push(key + "." + type + (e.error ? ":" + e.error : "")),
          );
        if (key === "start" && globalThis.fixture) {
          const { context, source, track } = globalThis.fixture;
          void context.resume();
          source.start();
          return native.call(this, track);
        }
        return native.apply(this, args);
      };
    }
    if (synth) observe(synth, "speak", ["start", "end", "error"]);
    if (speech)
      observe(speech.prototype, "start", [
        "start",
        "audiostart",
        "speechstart",
        "speechend",
        "audioend",
        "nomatch",
        "result",
        "end",
        "error",
      ]);
  });
  await click("Read aloud");
  await page
    .waitForFunction(() =>
      globalThis.observed.some((e) => /^speak\.(end|error)/.test(e)),
    )
    .catch(() => {});
  await click("Mute");
  globalThis.console.log(
    "Native language support",
    await page.evaluate(async () => {
      const speech =
        globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
      if (!speech?.available) return "unknown";
      return Promise.all(
        ["en-IN", "hi-IN", "en-US"].map(async (lang) => [
          lang,
          await speech
            .available({ langs: [lang], processLocally: true })
            .catch(() => "unknown"),
        ]),
      );
    }),
  );
  await click("Voice");
  await page.waitForFunction(
    () =>
      globalThis.observed.includes("start.audiostart") ||
      globalThis.observed.includes("start.end"),
  );
  await page
    .waitForFunction(
      () => globalThis.observed.includes("start.end"),
      undefined,
      { timeout: 10500 },
    )
    .catch(() => {});
  const stop = page.getByRole("button", { name: "Stop recording" });
  if (await stop.isVisible()) await stop.click();
  await page
    .waitForFunction(() => globalThis.observed.includes("start.end"))
    .catch(() => {});
  const events = await page.evaluate(() => globalThis.observed);
  const transcript = await input.inputValue();
  const heard = hindi
    ? /मसाला/.test(transcript) && /डोसा|दोसा/.test(transcript)
    : /masala/i.test(transcript) && /dosa|dosha/i.test(transcript);
  const spoken = events.includes("speak.start") && events.includes("speak.end");
  globalThis.console.log({
    events,
    matchedTranscript: heard,
    synthesisCompleted: spoken,
    playbackMs: await page.evaluate(() => globalThis.spokenMs),
    status: await page.locator(".voice [role=status]").textContent(),
  });
  assert.equal(await Order.countDocuments(), 0);
  const state = await (await page.request.get(origin + "/api/genie")).json();
  assert.equal(state.messages.length, 2, "dictation must stay in the editor");
  assert(
    spoken && heard && events.includes("start.result"),
    "Native speech verification incomplete",
  );
} finally {
  await browser?.close();
  api?.close();
  await mongoose.disconnect();
  await db?.stop();
  rmSync(dir, { recursive: true, force: true });
}
