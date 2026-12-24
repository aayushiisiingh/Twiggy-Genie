import { useState, useRef, useEffect } from "react";
import { Mic, Square, Volume2, VolumeX } from "lucide-react";
import { Button } from "./ui";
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
  const installed = useRef("");
  useEffect(() => {
    const engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    let current = true;
    installed.current = "";
    // Only use existing packs. Never initiate a language download on a user's device.
    void engine
      ?.available?.({ langs: [lang], processLocally: true })
      .then((status) => {
        if (current && status === "available") installed.current = lang;
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [lang]);
  useEffect(
    () => () => {
      record(false);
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
      utterance.lang = lang;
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
  }, [reply, speak, busy, lang]);
  function mic() {
    if (active) {
      recognition.current?.stop();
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
      r.lang = lang;
      if (installed.current === lang && "processLocally" in r) {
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
      say("");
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
          title="Your browser may send speech to its recognition service"
          disabled={busy}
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
        <select
          disabled={active}
          aria-label="Speech language"
          value={lang}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="en-IN">English</option>
          <option value="hi-IN">हिन्दी</option>
        </select>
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
      <small role="status">{active ? "● Recording…" : info}</small>
    </div>
  );
}
