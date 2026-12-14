import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Send,
  Square,
  Settings2,
  ShoppingBag,
  AudioLines,
  ArrowRight,
} from "lucide-react";
import { canLocal, useVoice } from "./useVoice.ts";
import { api, Modal, errorText } from "../ui.tsx";
import { money, type Menu, type Line } from "../../packages/shared/model.ts";
type Reply = {
  conversation: string;
  text: string;
  english?: string;
  choices: string[];
  cart?: Line[];
  review?: boolean;
  finished: boolean;
};
export default function Chat({
  agent,
  close,
  cart,
  change,
  review,
}: {
  agent: Menu["agent"];
  close: () => void;
  cart: Line[];
  change: (lines: Line[]) => void;
  review: () => void;
}) {
  const [language, languageChange] = useState(() =>
    localStorage.getItem("assistant-language") === "hi-IN" ? "hi-IN" : "en-IN",
  );
  const hi = language === "hi-IN";
  const L = (en: string, hindi: string) => (hi ? hindi : en);
  const [history, append] = useState<{ text: string; me: boolean }[]>([]);
  const [input, set] = useState(""),
    [busy, wait] = useState(false),
    [settings, configure] = useState(false);
  const [choices, suggest] = useState<string[]>();
  const current = useRef<string | undefined>(undefined),
    messages = useRef<HTMLDivElement>(null),
    inFlight = useRef(false);
  const voice = useVoice((text) => send(text, true), language);
  const greeting = L(
    agent.greeting,
    "नमस्ते! मैं आपका ऑर्डर कार्ट में जोड़ सकता हूँ या टेबल बुक कर सकता हूँ।",
  );
  const actions = choices ?? [
    ...agent.topics.map(
      (t) =>
        ({
          orders: L("Add dishes", "ऑर्डर"),
          reservations: L("Reserve", "टेबल बुक"),
          info: L("Hours", "खुलता"),
          menu: L("Menu", "मेन्यू"),
        })[t],
    ),
    L("Staff", "स्टाफ"),
  ];
  useEffect(() => {
    const box = messages.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [history, voice.partial, busy]);
  async function send(text: string, spoken = false) {
    if (!text.trim() || inFlight.current) return;
    inFlight.current = true;
    if (!spoken) voice.stop();
    set("");
    wait(true);
    append((h) => [...h, { text, me: true }]);
    try {
      const res = await api<Reply>("/chat", {
        conversation: current.current,
        message: text,
        voice: spoken,
        language,
        cart,
      });
      current.current = res.conversation;
      append((h) => [...h, { text: res.text, me: false }]);
      suggest(res.choices);
      if (res.cart) change(res.cart);
      if (res.review) {
        voice.stop();
        review();
        return;
      }
      if (spoken) voice.speak(res.text, res.finished, res.english);
    } catch (e) {
      voice.stop();
      append((h) => [...h, { text: errorText(e), me: false }]);
    } finally {
      wait(false);
      inFlight.current = false;
    }
  }
  const phase = hi
    ? {
        off: "वॉइस चैट",
        Listening: "सुन रहा हूँ",
        Speaking: "बोल रहा हूँ",
        Checking: "देख रहा हूँ",
        Transcribing: "आवाज़ समझ रहा हूँ",
      }[voice.phase]
    : voice.phase;
  const speak = () => {
    configure(false);
    voice.start(history.length ? undefined : greeting, agent.greeting);
  };
  return (
    <Modal title={L("Restaurant assistant", "रेस्टोरेंट सहायक")} close={close}>
      <div className="chatTools">
        <div className="languages">
          {["en-IN", "hi-IN"].map((lang, i) => (
            <button
              key={lang}
              disabled={busy}
              aria-pressed={language === lang}
              onClick={() => {
                voice.stop();
                voice.pick("");
                languageChange(lang);
                localStorage.setItem("assistant-language", lang);
                suggest(undefined);
              }}
            >
              {i ? "हिन्दी" : "English"}
            </button>
          ))}
        </div>
        {agent.voice && (
          <button
            aria-label="Voice settings"
            aria-expanded={settings}
            className="icon"
            onClick={() => {
              voice.stop();
              configure(!settings);
            }}
          >
            <Settings2 />
          </button>
        )}
      </div>
      {settings && (
        <section className="voiceSettings stack">
          <div className="pair">
            <label>
              {L("Recognition", "माइक्रोफ़ोन")}
              <select
                value={voice.engine}
                onChange={(e) =>
                  voice.choose(e.target.value as typeof voice.engine)
                }
              >
                <option value="auto">Auto</option>
                <option value="browser">Browser</option>
                {canLocal && <option value="local">Local Whisper</option>}
              </select>
            </label>
            <label>
              {L("Speed", "रफ़्तार")}
              <select
                value={voice.rate}
                onChange={(e) => voice.speed(Number(e.target.value))}
              >
                {[0.8, 0.9, 1, 1.1, 1.2].map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            {L("Speaking voice", "आवाज़")}
            <select
              value={voice.voiceName}
              onChange={(e) => voice.pick(e.target.value)}
            >
              <option value="">Automatic</option>
              {voice.voices.map((v) => (
                <option key={v.voiceURI} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <small>
            {L(
              "Browser speech may use online services. On this computer, Auto can switch to local Whisper. Audio clips aren’t saved by this app.",
              "ब्राउज़र ऑनलाइन सेवा इस्तेमाल कर सकता है। इस कंप्यूटर पर लोकल Whisper भी उपलब्ध है। ऐप रिकॉर्डिंग सेव नहीं करता।",
            )}
          </small>
        </section>
      )}
      {agent.voice && (
        <section className={"voiceBar " + voice.phase}>
          {voice.active ? (
            <>
              <div className="voiceStatus" role="status">
                <AudioLines
                  style={{
                    transform: "scale(" + (1 + voice.level * 0.4) + ")",
                  }}
                />
                {phase}…
              </div>
              {voice.phase === "Speaking" && (
                <button className="small" onClick={voice.interrupt}>
                  <Mic />
                  {L("Interrupt", "बोलें")}
                </button>
              )}
              <button
                className="icon endVoice"
                aria-label="End voice"
                title="End voice"
                onClick={() => voice.stop()}
              >
                <Square />
              </button>
            </>
          ) : (
            <button className="primary" disabled={busy} onClick={speak}>
              <Mic />
              {L("Start voice chat", "बात शुरू करें")}
            </button>
          )}
          {hi && voice.englishOnly && (
            <small>
              हिन्दी आवाज़ उपलब्ध नहीं है। लिखित जवाब हिन्दी में और आवाज़ अंग्रेज़ी में होगी।
            </small>
          )}
          {voice.hint && <small role="status">{voice.hint}</small>}
        </section>
      )}
      <div className="messages" aria-live="polite" ref={messages}>
        <p>{greeting}</p>
        {history.map((m, i) => (
          <p key={i} className={m.me ? "me" : ""}>
            {m.text}
          </p>
        ))}
        {voice.partial && <p className="me interim">{voice.partial}…</p>}
        {busy && <p>{L("Checking…", "देख रहा हूँ…")}</p>}
      </div>
      <div className="suggestions">
        {actions.map((t, i) => (
          <button
            key={i}
            className="small"
            disabled={busy}
            onClick={() => send(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {cart.length > 0 && (
        <button className="chatBasket" disabled={busy} onClick={review}>
          <ShoppingBag />
          {L("View cart", "कार्ट देखें")} · {cart.reduce((s, l) => s + l.qty, 0)}
          <b>{money(cart.reduce((s, l) => s + l.qty * l.price, 0))}</b>
          <ArrowRight />
        </button>
      )}
      <form
        className="flex"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          aria-label="Message"
          onFocus={() => voice.stop()}
          placeholder={L("Type a message", "यहाँ लिखें")}
          value={input}
          onChange={(e) => set(e.target.value)}
          maxLength={250}
        />
        <button
          className="primary icon"
          aria-label="Send"
          disabled={busy || !input.trim()}
        >
          <Send />
        </button>
      </form>
      <small>
        {L(
          "Orders go to the kitchen only when you tap Place order.",
          "किचन में भेजने के लिए कार्ट में Place order दबाएँ।",
        )}
      </small>
    </Modal>
  );
}
