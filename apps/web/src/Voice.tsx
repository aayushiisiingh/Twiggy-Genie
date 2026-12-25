import { useId, useState, useRef, useEffect } from "react";
import { Mic, Square, Volume2, VolumeX } from "lucide-react";
import { Button } from "./ui";
import { canRecord, dictate } from "./dictation";
interface Recognition {
  lang: string;
  processLocally?: boolean;
  start(): void;
  abort(): void;
  stop(): void;
  onresult: (e: {
    results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }>;
  }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
}
interface Speech {
  new (): Recognition;
  available?(options: {
    langs: string[];
    processLocally: true;
  }): Promise<string>;
}
export function Voice({
  reply,
  write,
  record,
  active,
  busy,
}: {
  reply: string;
  write: (s: string) => void;
  record: (s: boolean) => void;
  active: boolean;
  busy: boolean;
}) {
  const w = window as Window & {
    SpeechRecognition?: Speech;
    webkitSpeechRecognition?: Speech;
  };

  const [lang, choose] = useState("en-IN"),
    [info, say] = useState(""),
    [speak, toggle] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const cloud = useRef<AbortController | null>(null);
  const [stop, setStop] = useState<(() => void) | null>(null);
  const disclosure = useId();
  const [available, enable] = useState(false);
  const [mode, select] = useState("browser");
  const browserLang = lang === "hinglish" ? "hi-IN" : lang;
  useEffect(() => {
    if (!canRecord()) return;
    const controller = new AbortController();
    void fetch("/api/genie/voice", { signal: controller.signal })
      .then(async (res) => {
        if (
          res.ok &&
          (await res.json()).available &&
          !controller.signal.aborted
        ) {
          enable(true);
          if (!recognition.current) select("groq");
        }
      })
      .catch(() => {
        /* A failed capability check leaves browser mode selected. */
      });
    return () => controller.abort();
  }, []);
  const installed = useRef("");
  useEffect(() => {
    const engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    let current = true;
    installed.current = "";
    // Only use existing packs. Never initiate a language download on a user's device.
    void engine
      ?.available?.({ langs: [browserLang], processLocally: true })
      .then((status) => {
        if (current && status === "available") installed.current = browserLang;
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [browserLang]);
  useEffect(
    () => () => {
      record(false);
      cloud.current?.abort();
      cloud.current = null;
      const current = recognition.current;
      recognition.current = null;
      current?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );
  useEffect(() => {
    if (!speak || !reply || busy) return;
    let cancelled = false;
    function unavailable() {
      if (cancelled) return;
      toggle(false);
      say("Speech output unavailable. Read the reply in chat.");
    }
    try {
      const utterance = new SpeechSynthesisUtterance(reply);
      utterance.lang = browserLang;
      utterance.onerror = (event) => {
        if (!["canceled", "interrupted"].includes(event.error)) unavailable();
      };
      speechSynthesis.cancel();
      speechSynthesis.speak(utterance);
    } catch {
      unavailable();
    }
    return () => {
      cancelled = true;
      window.speechSynthesis?.cancel();
    };
  }, [reply, speak, busy, browserLang]);
  function cancelRecording() {
    cloud.current?.abort();
    cloud.current = null;
    setStop(null);
    record(false);
    say("Voice input cancelled.");
  }
  async function capture() {
    const controller = new AbortController();
    cloud.current = controller;
    record(true);
    say("Waiting for microphone access…");
    try {
      const result = await dictate(
        lang,
        controller.signal,
        (finish) => {
          setStop(() => finish);
          say("● Recording…");
        },
        () => {
          setStop(null);
          say("Transcribing…");
        },
      );
      if (controller.signal.aborted) return;
      if (typeof result === "string") {
        say(result);
        return;
      }
      write(result.text);
      say("Review or edit the transcript, then press Send.");
    } catch (error) {
      if (!controller.signal.aborted)
        say(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Microphone permission denied. Type instead."
            : "Could not transcribe. Try Browser mode or type instead.",
        );
    } finally {
      if (cloud.current === controller) {
        setStop(null);
        cloud.current = null;
        record(false);
      }
    }
  }
  function mic() {
    if (active) {
      if (cloud.current) {
        stop?.();
        return;
      }
      recognition.current?.stop();
      return;
    }
    if (mode === "groq") {
      window.speechSynthesis?.cancel();
      void capture();
      return;
    }
    const Recognizer = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Recognizer) {
      say(
        "Voice input unavailable in this browser. Type your message instead.",
      );
      return;
    }
    try {
      window.speechSynthesis?.cancel();
      const r = new Recognizer();
      recognition.current = r;
      r.lang = browserLang;
      if (installed.current === browserLang && "processLocally" in r) {
        r.processLocally = true;
      }
      let finished = false;
      r.onresult = (e) => {
        if (recognition.current !== r || finished) return;
        const transcript = Array.from(e.results)
          .filter((result) => result.isFinal !== false)
          .map((result) => result[0]?.transcript)
          .join(" ")
          .trim();
        if (!transcript) return;
        finished = true;
        write(transcript.slice(0, 1200));
        say("Review or edit the transcript, then press Send.");
      };
      r.onerror = (e) => {
        if (recognition.current !== r || finished) return;
        finished = true;
        say(
          e.error === "not-allowed" || e.error === "service-not-allowed"
            ? "Microphone permission denied. Type instead."
            : e.error === "network"
              ? "Speech service unavailable. Check your connection or type instead."
              : "Could not hear you. Retry or type instead.",
        );
      };
      r.onend = () => {
        if (recognition.current !== r) return;
        if (!finished) say("No transcript received. Retry or type instead.");
        record(false);
        recognition.current = null;
      };
      record(true);
      say("● Recording…");
      r.start();
    } catch {
      recognition.current = null;
      record(false);
      say("Microphone unavailable. Type instead.");
    }
  }
  return (
    <div className="voice">
      <div className="row">
        <Button
          className={"mini " + (active ? "record" : "")}
          title={
            mode === "groq"
              ? "Record up to 20 seconds for Groq transcription"
              : "Your browser may send speech to its recognition service"
          }
          aria-describedby={mode === "groq" && !active ? disclosure : undefined}
          disabled={busy || (active && mode === "groq" && !stop)}
          onClick={mic}
        >
          {active ? (
            <>
              <Square />
              Stop recording
            </>
          ) : (
            <>
              <Mic />
              Voice
            </>
          )}
        </Button>
        {active && mode === "groq" && (
          <Button className="mini" onClick={cancelRecording}>
            Cancel voice
          </Button>
        )}
        <select
          disabled={active}
          aria-label="Speech language"
          value={lang}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="en-IN">English</option>
          <option value="hi-IN">हिन्दी</option>
          <option value="hinglish">Hinglish</option>
        </select>
        {available && (
          <select
            aria-label="Voice service"
            value={mode}
            disabled={active}
            onChange={(e) => {
              select(e.target.value);
              say("");
            }}
          >
            <option value="groq">Groq</option>
            <option value="browser">Browser</option>
          </select>
        )}
        <Button
          className="mini"
          disabled={active}
          aria-pressed={speak}
          onClick={() =>
            window.speechSynthesis
              ? toggle(!speak)
              : say("Speech output unavailable.")
          }
        >
          {speak ? (
            <>
              <Volume2 />
              Mute
            </>
          ) : (
            <>
              <VolumeX />
              Read aloud
            </>
          )}
        </Button>
      </div>
      {mode === "groq" && !active && (
        <small id={disclosure}>
          Voice sends up to 20 seconds of audio to Groq. Review the text before
          sending.
        </small>
      )}
      <small role="status">{info}</small>
    </div>
  );
}
