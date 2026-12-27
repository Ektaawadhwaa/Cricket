import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export default function VoiceButton({ onText }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  if (!Recognition) return null; // browser has no speech support

  function start() {
    setError("");
    try {
      const recognition = new Recognition();
      recognition.lang = "en-IN";
      recognition.onresult = (e) => onText(e.results[0][0].transcript);
      recognition.onerror = () => {
        setError("Could not hear you. Please type or try again.");
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setError("Could not start voice input. Please type or try again.");
    }
  }

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={start}
        disabled={listening}
        aria-label={listening ? "Listening for your question" : "Speak your question"}
        aria-pressed={listening}
        title={listening ? "Listening…" : "Speak your question"}
        className="grid h-12 w-12 place-items-center rounded-xl border border-lime/50 text-lime hover:bg-lime/10 disabled:opacity-60"
      >
        <Mic size={20} aria-hidden="true" />
      </button>
      {error && <p role="alert" className="absolute right-0 top-full z-10 mt-1 w-52 rounded-lg border border-rose-500/30 bg-panel px-3 py-2 text-xs text-rose-200">{error}</p>}
    </div>
  );
}
