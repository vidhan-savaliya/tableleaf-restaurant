import { useEffect, useRef, useState } from "react";
import { recordTurn } from "./localMic.ts";
type Phase = "off" | "Speaking" | "Listening" | "Checking" | "Transcribing";
type Recognizer = {
  lang: string;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: (event: {
    results: ArrayLike<
      ArrayLike<{ transcript: string }> & { isFinal?: boolean }
    >;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognizer;
  webkitSpeechRecognition?: new () => Recognizer;
};
export const canLocal =
  ["127.0.0.1", "localhost"].includes(location.hostname) &&
  !!window.AudioWorkletNode &&
  !!navigator.mediaDevices;
function pronounce(text: string, hi: boolean) {
  return text
    .replace(
      /₹([\d,.]+)/g,
      (_, n) => n.replace(/,$/, "") + (hi ? " रुपये" : " rupees"),
    )
    .replace(
      /(\d\d):(\d\d) – (\d\d):(\d\d)/g,
      (_, a, b, c, d) => a + ":" + b + (hi ? " से " : " to ") + c + ":" + d,
    )
    .replace(/ × /g, " ")
    .replace(/ · /g, ", ");
}
export function useVoice(onMessage: (text: string) => void, language: string) {
  const [phase, setPhase] = useState<Phase>("off"),
    [hint, setHint] = useState(""),
    [partial, show] = useState(""),
    [level, meter] = useState(0);
  const [engine, choose] = useState<"auto" | "local" | "browser">("auto");
  const [voices, options] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, pick] = useState(""),
    [rate, speed] = useState(1);
  const callback = useRef(onMessage);
  callback.current = onMessage;
  const session = useRef(0),
    running = useRef(false),
    silent = useRef(0),
    fallback = useRef(false);
  const recognition = useRef<Recognizer | null>(null),
    clip = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const browser = window as SpeechWindow;
  const Recognition =
    browser.SpeechRecognition || browser.webkitSpeechRecognition;
  const hi = language === "hi-IN";
  const local =
    engine === "local" ||
    (engine === "auto" && canLocal && (fallback.current || !Recognition));
  function clear() {
    session.current++;
    clearTimeout(timer.current);
    recognition.current?.abort();
    recognition.current = null;
    clip.current?.abort();
    clip.current = null;
    if (running.current) window.speechSynthesis?.cancel();
    show("");
    meter(0);
  }
  function stop(reason = "") {
    clear();
    running.current = false;
    setPhase("off");
    setHint(reason);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    const synth = window.speechSynthesis;
    const refresh = () => options(synth?.getVoices?.() || []);
    refresh();
    synth?.addEventListener?.("voiceschanged", refresh);
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      synth?.removeEventListener?.("voiceschanged", refresh);
      stop();
    };
  }, []);
  function schedule(delay = 220) {
    const token = session.current;
    timer.current = window.setTimeout(() => {
      if (session.current === token && running.current) listen();
    }, delay);
  }
  function listen() {
    if (!running.current) return;
    clear();
    setPhase("Listening");
    const token = session.current;
    const permission = hi
      ? "ब्राउज़र में माइक्रोफ़ोन की अनुमति दें या नीचे लिखें।"
      : "Allow microphone access in your browser and Windows settings, then try again.";
    function silence() {
      if (session.current !== token) return;
      clear();
      if (++silent.current <= 1) {
        setHint(hi ? "मैं सुन रहा हूँ…" : "Still here. Try speaking again.");
        schedule(420);
      } else
        stop(
          hi
            ? "आवाज़ नहीं मिली। फिर शुरू करें।"
            : "Paused after silence. Tap Start to resume.",
        );
    }
    function heard(raw: string) {
      if (session.current !== token) return;
      const text = raw.trim();
      if (!text) return silence();
      clear();
      silent.current = 0;
      setHint("");
      if (
        /^(stop voice|end voice|pause voice|आवाज बंद|आवाज़ बंद|बात बंद करो)[.!?।]?$/i.test(
          text,
        )
      )
        return stop();
      setPhase("Checking");
      callback.current(text);
    }
    if (
      engine === "local" ||
      (engine === "auto" && canLocal && (fallback.current || !Recognition))
    ) {
      const controller = (clip.current = new AbortController());
      setHint(hi ? "लोकल माइक चालू" : "Local mic on");
      recordTurn(
        language,
        controller.signal,
        () => {
          if (session.current === token) setPhase("Transcribing");
        },
        meter,
      )
        .then(heard)
        .catch((e) => {
          if (session.current === token)
            stop(
              e.name === "NotAllowedError"
                ? permission
                : e.message || "Microphone unavailable.",
            );
        });
      return;
    }
    if (!Recognition)
      return stop(
        "Voice input unavailable here. Choose another microphone mode or type below.",
      );
    try {
      const rec = (recognition.current = new Recognition());
      rec.lang = language;
      rec.interimResults = true;
      rec.onresult = (event) => {
        if (session.current !== token) return;
        const rows = Array.from(event.results);
        const text = rows
          .map((r) => r[0]?.transcript)
          .join(" ")
          .trim();
        if (rows.some((row) => row.isFinal === false)) {
          show(text);
          return;
        }
        heard(text);
      };
      rec.onerror = ({ error }) => {
        if (session.current !== token) return;
        if (error === "no-speech") return silence();
        if (error === "not-allowed") return stop(permission);
        if (
          engine === "auto" &&
          canLocal &&
          ["network", "service-not-allowed", "language-not-supported"].includes(
            error,
          )
        ) {
          clear();
          fallback.current = true;
          schedule();
          return;
        }
        stop(
          error === "audio-capture"
            ? "No microphone detected. Check the input device."
            : "Speech failed. Check your connection or type below.",
        );
      };
      rec.onend = silence;
      rec.start();
      timer.current = window.setTimeout(silence, 22000);
    } catch {
      stop(permission);
    }
  }
  const englishOnly =
    hi &&
    voices.length > 0 &&
    !voices.some((v) => v.lang.toLowerCase().startsWith("hi"));
  function speak(text: string, finished = false, english?: string) {
    if (!running.current) return;
    clear();
    const token = session.current;
    const synth = window.speechSynthesis;
    const output = englishOnly ? "en-IN" : language;
    const matching = voices.filter((v) =>
      v.lang.toLowerCase().startsWith(output.slice(0, 2)),
    );
    const selected =
      matching.find((v) => v.name === voiceName) ||
      matching.find(
        (v) => v.lang === output && /natural|neural|google/i.test(v.name),
      ) ||
      matching.find((v) => v.lang === output) ||
      matching[0];
    function end() {
      if (session.current !== token) return;
      clearTimeout(timer.current);
      if (finished) stop();
      else schedule();
    }
    function failed() {
      if (session.current !== token) return;
      setHint(
        hi
          ? "हिन्दी आवाज़ उपलब्ध नहीं। जवाब स्क्रीन पर पढ़ें।"
          : "No spoken output. Read the reply above.",
      );
      end();
    }
    if (!synth || (hi && voices.length && !selected)) return failed();
    setPhase("Speaking");
    try {
      const reply = new SpeechSynthesisUtterance(
        pronounce(englishOnly && english ? english : text, hi && !englishOnly),
      );
      reply.lang = output;
      reply.rate = rate;
      if (selected) reply.voice = selected;
      reply.onend = end;
      reply.onerror = failed;
      timer.current = window.setTimeout(
        () => {
          if (token === session.current) {
            clear();
            if (finished) stop();
            else listen();
          }
        },
        Math.max(9000, reply.text.length * 140),
      );
      synth.speak(reply);
    } catch {
      failed();
    }
  }
  function start(greeting?: string, english?: string) {
    if (!window.isSecureContext)
      return stop(
        "Open this menu over HTTPS or localhost for microphone access.",
      );
    silent.current = 0;
    running.current = true;
    setHint("");
    if (greeting) speak(greeting, false, english);
    else listen();
  }
  return {
    phase,
    hint,
    partial,
    level,
    start,
    stop,
    speak,
    interrupt: listen,
    active: phase !== "off",
    engine,
    choose,
    local,
    englishOnly,
    voices: voices.filter((v) =>
      v.lang
        .toLowerCase()
        .startsWith(englishOnly ? "en" : language.slice(0, 2)),
    ),
    voiceName,
    pick,
    rate,
    speed,
  };
}
