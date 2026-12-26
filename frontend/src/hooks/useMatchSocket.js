import { useEffect, useRef, useState } from "react";

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:5000";

/**
 * Maintains the last server sequence per match, deduplicates ball events,
 * and reconnects with capped exponential backoff plus jitter.
 */
export function useMatchSocket(matchId, initialSeq, token, onEvent) {
  const [reconnecting, setReconnecting] = useState(false);
  const seqByMatch = useRef({});
  const callback = useRef(onEvent);
  callback.current = onEvent;

  if (matchId && seqByMatch.current[matchId] === undefined) {
    seqByMatch.current[matchId] = initialSeq || 0;
  }

  useEffect(() => {
    if (!matchId) return;
    seqByMatch.current[matchId] = Math.max(seqByMatch.current[matchId] ?? 0, initialSeq || 0);
  }, [matchId, initialSeq]);

  useEffect(() => {
    if (!matchId) return undefined;
    let disposed = false;
    let socket = null;
    let retry = 0;
    let hasConnected = false;
    let timer;
    let stableTimer;
    const deliver = (event) => {
      if (event.type === "ball") {
        const current = seqByMatch.current[matchId] ?? 0;
        if (Number(event.seq) <= current) return;
        seqByMatch.current[matchId] = Number(event.seq);
      }
      callback.current?.(event);
    };

    const connect = () => {
      if (disposed) return;
      const since = seqByMatch.current[matchId] ?? (initialSeq || 0);
      const replay = hasConnected;
      const url = replay
        ? `${WS_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`
        : `${WS_URL}/ws?matchId=${encodeURIComponent(matchId)}`;
      const ws = new WebSocket(url);
      socket = ws;

      ws.onopen = () => {
        if (disposed || socket !== ws) return;
        hasConnected = true;
        setReconnecting(false);
        clearTimeout(stableTimer);
        stableTimer = setTimeout(() => {
          if (!disposed && socket === ws) retry = 0;
        }, 3000);
      };

      ws.onmessage = (message) => {
        if (disposed || socket !== ws) return;
        try { deliver(JSON.parse(message.data)); } catch { /* Ignore malformed event payload. */ }
      };

      ws.onerror = () => {
        if (disposed || socket !== ws) return;
        ws.close();
      };

      ws.onclose = () => {
        clearTimeout(stableTimer);
        if (disposed || socket !== ws) return;
        setReconnecting(true);
        retry += 1;
        const base = Math.min(1000 * (2 ** Math.min(retry, 6)), 30000);
        const jitter = Math.floor(Math.random() * 800);
        timer = setTimeout(connect, base + jitter);
      };
    };

    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(stableTimer);
      socket?.close();
    };
  }, [matchId]);

  return {
    reconnecting,
    lastSeq: { current: matchId ? (seqByMatch.current[matchId] ?? 0) : 0 }
  };
}
