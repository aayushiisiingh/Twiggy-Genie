import { test } from "node:test";
import assert from "node:assert/strict";
import { base } from "./fixture.js";
import { account } from "./genie-fixture.js";
import { Message, Order } from "../src/models.js";

test("voice input requires a session, checks origin, caps audio and never treats speech as approval", async (t) => {
  const a = await account();
  const key = process.env.GROQ_API_KEY;
  t.after(() => {
    if (key === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = key;
  });
  const request = globalThis.fetch;
  const capability = () =>
    request(base + "/api/genie/voice", { headers: { cookie: a.cookie } });
  const post = (
    lang = "en-IN",
    body = Buffer.alloc(32000, 5),
    headers: Record<string, string> = {},
  ) =>
    request(base + "/api/genie/transcribe/" + lang, {
      method: "POST",
      headers: {
        cookie: a.cookie,
        "content-type": "application/octet-stream",
        ...headers,
      },
      body,
    });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls++;
    assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
    const data = init.body as FormData;
    assert.equal(data.get("language"), ["en", "hi", null, "en"][calls - 1]);
    const file = data.get("file") as File;
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.length, 32044);
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.readUInt32LE(24), 16000);
    if (calls === 4)
      return new Response("private provider error", { status: 502 });
    return Response.json({ text: ["yes", "हाँ", "ओरदर कर दो"][calls - 1] });
  });
  delete process.env.GROQ_API_KEY;
  assert.deepEqual(await (await capability()).json(), { available: false });
  assert.equal((await post()).status, 503);
  process.env.GROQ_API_KEY = "test-placeholder";
  assert.deepEqual(await (await capability()).json(), { available: true });
  assert.equal((await post("en-IN", undefined, { cookie: "" })).status, 401);
  assert.equal(
    (await post("hi-IN", undefined, { origin: "https://other.invalid" }))
      .status,
    403,
  );
  assert.equal((await post("unknown")).status, 400);
  assert.equal(
    (await post("hi-IN", undefined, { "content-type": "text/plain" })).status,
    415,
  );
  assert.equal((await post("en-IN", Buffer.alloc(640002))).status, 413);
  assert.equal((await post("en-IN", Buffer.alloc(32000))).status, 422);
  assert.equal(calls, 0);
  for (const [lang, text] of [
    ["en-IN", "yes"],
    ["hi-IN", "हाँ"],
    ["hinglish", "ऑर्डर कर दो"],
  ] as const) {
    const res = await post(lang);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), { text });
  }
  const error = await post();
  assert.equal(error.status, 502);
  assert.deepEqual(await error.json(), { error: "VOICE_UNAVAILABLE" });
  assert.equal((await post()).status, 429);
  assert.equal(calls, 4);
  assert.equal(await Message.countDocuments(), 0);
  assert.equal(await Order.countDocuments(), 0);
});
