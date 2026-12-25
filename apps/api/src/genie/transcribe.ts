import { raw, type Request, type Response } from "express";
import { z } from "zod";

const rate = 16000;
const parseAudio = raw({
  type: "application/octet-stream",
  limit: 20 * rate * 2,
  inflate: false,
});
const language = z.enum(["en-IN", "hi-IN", "hinglish"]);

// Accept only bounded mono PCM. No uploaded filenames, URLs, compressed
// containers or client-supplied duration metadata reach the provider.
function wav(pcm: Buffer) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return new Blob([header, new Uint8Array(pcm)], { type: "audio/wav" });
}

const transcript = z.object({
  text: z.string().trim().min(1).max(1200),
  segments: z.array(z.object({ no_speech_prob: z.number() })).optional(),
});

export async function transcribe(req: Request, res: Response) {
  const lang = language.safeParse(req.params.lang);
  if (!lang.success) return res.status(400).json({ error: "INVALID_LANGUAGE" });
  if (!req.is("application/octet-stream") || req.headers["content-encoding"])
    return res.status(415).json({ error: "PCM_REQUIRED" });
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: "VOICE_UNAVAILABLE" });
  await new Promise<void>((resolve, reject) =>
    parseAudio(req, res, (err) => (err ? reject(err) : resolve())),
  );
  const pcm = req.body;
  if (!Buffer.isBuffer(pcm) || pcm.length < rate || pcm.length % 2)
    return res.status(400).json({ error: "INVALID_AUDIO" });
  let voiced = 0;
  for (let i = 0; i < pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) > 200) voiced++;
  }
  if (voiced < 160) return res.status(422).json({ error: "NO_SPEECH" });

  const data = new FormData();
  data.set("model", "whisper-large-v3");
  data.set("response_format", "verbose_json");
  if (lang.data !== "hinglish")
    data.set("language", lang.data === "hi-IN" ? "hi" : "en");
  data.set("file", wav(pcm), "speech.wav");
  const cancel = new AbortController();
  res.once("close", () => cancel.abort());
  try {
    const upstream = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: { Authorization: "Bearer " + key },
        redirect: "error",
        signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(20000)]),
        body: data,
      },
    );
    if (upstream.status === 429)
      return res.status(429).json({ error: "VOICE_BUSY" });
    if (!upstream.ok)
      return res.status(502).json({ error: "VOICE_UNAVAILABLE" });
    const result = transcript.safeParse(await upstream.json());
    if (
      !result.success ||
      result.data.segments?.every((s) => s.no_speech_prob > 0.8)
    )
      return res.status(422).json({ error: "NO_SPEECH" });
    // Normalize only standalone spelling variants, before the user reviews
    // the draft. Never infer missing words, restrictions or confirmation.
    const text = result.data.text.replace(
      /(?<![\p{L}\p{M}])(?:ओर्डर|आर्डर|ओरदर(?=\s+कर))(?![\p{L}\p{M}])/gu,
      "ऑर्डर",
    );
    res.json({ text });
  } catch {
    if (!res.destroyed) res.status(502).json({ error: "VOICE_UNAVAILABLE" });
  }
}
