import { useEffect, useRef, useState } from "react";

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export default function VoiceButton({ onText }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  if (!Recognition) return null; // browser has no speech support

  function start() {
    const recognition = new Recognition();
    recognition.lang = "en-IN";
    recognition.onresult = (e) => onText(e.results[0][0].transcript);
    recognition.onerror = () => setError("Could not hear you. Please type or try again.");
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError("");
    setListening(true);
    recognition.start();
  }

  return (
    <div>
      <button type="button" onClick={start} disabled={listening} className="rounded-lg border border-lime/50 px-3 py-2 text-sm text-lime">
        {listening ? "Listening…" : "🎤 Speak your question"}
      </button>
      <p role="status" className="mt-1 text-xs text-muted">{error}</p>
    </div>
  );
}
