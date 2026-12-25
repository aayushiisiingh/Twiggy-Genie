// Convert the browser's own recording to a single 16 kHz channel. The API
// accepts at most 20 seconds of signed 16-bit little-endian samples.
async function pcm(recording: Blob) {
  const audio = new OfflineAudioContext(1, 1, 16000);
  const decoded = await audio.decodeAudioData(await recording.arrayBuffer());
  const samples = decoded.getChannelData(0).subarray(0, 20 * 16000);
  const bytes = new DataView(new ArrayBuffer(samples.length * 2));
  for (let i = 0; i < samples.length; i++)
    bytes.setInt16(i * 2, Math.max(-1, Math.min(1, samples[i]!)) * 32767, true);
  return bytes.buffer;
}

export function canRecord() {
  return (
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof MediaRecorder !== "undefined" &&
    typeof OfflineAudioContext !== "undefined"
  );
}

export async function dictate(
  language: string,
  signal: AbortSignal,
  ready: (stop: () => void) => void,
  processing: () => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1 },
  });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  let timer: number | undefined;
  let recording: Blob;
  try {
    signal.throwIfAborted();
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    recording = await new Promise<Blob>((resolve, reject) => {
      const stop = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };
      signal.addEventListener("abort", stop, { once: true });
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.onerror = () => reject(new Error("Recording failed"));
      recorder.onstop = () => {
        signal.removeEventListener("abort", stop);
        resolve(new Blob(parts, { type: recorder.mimeType }));
      };
      recorder.start();
      timer = window.setTimeout(stop, 20000);
      ready(stop);
    });
  } finally {
    window.clearTimeout(timer);
    release();
  }
  signal.throwIfAborted();
  processing();
  const body = await pcm(recording);
  signal.throwIfAborted();
  const res = await fetch(
    "/api/genie/transcribe/" + encodeURIComponent(language),
    {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body,
      signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
      redirect: "error",
    },
  );
  if (res.status === 422 || res.status === 400)
    return "Could not hear you. Retry or type instead.";
  if (res.status === 429)
    return "Voice is busy. Try again later or type instead.";
  if (!res.ok) throw new Error("Transcription failed");
  const { text } = await res.json();
  if (typeof text !== "string" || !text.trim())
    throw new Error("Empty transcript");
  return { text };
}
