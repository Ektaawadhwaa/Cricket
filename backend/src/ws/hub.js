import { WebSocketServer, WebSocket } from "ws";
import { prisma } from "../lib/prisma.js";
import { formatBallEvent } from "../lib/cricket.js";

const matchClients = new Map();

function addClient(matchId, client) {
  if (!matchClients.has(matchId)) {
    matchClients.set(matchId, new Set());
  }
  matchClients.get(matchId).add(client);
}

function removeClient(matchId, client) {
  const set = matchClients.get(matchId);
  if (!set) return;
  set.delete(client);
  if (set.size === 0) {
    matchClients.delete(matchId);
  }
}

export function getMatchViewerCount(matchId) {
  const set = matchClients.get(matchId);
  if (!set || set.size === 0) return 0;
  let openCount = 0;
  for (const client of set) {
    if (client.ws.readyState === WebSocket.OPEN) {
      openCount += 1;
    } else if (client.ws.readyState === WebSocket.CLOSED || client.ws.readyState === WebSocket.CLOSING) {
      removeClient(matchId, client);
    }
  }
  return openCount;
}

function safeSend(ws, payload) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(payload);
    return true;
  } catch {
    return false;
  }
}

export function broadcastToMatch(matchId, event) {
  const set = matchClients.get(matchId);
  if (!set || set.size === 0) return;

  const payload = JSON.stringify(event);
  for (const client of set) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    if (client.replaying) {
      client.buffer.push(event);
      continue;
    }

    if (event.type === "ball") {
      if (Number(event.seq) <= client.lastSentSeq) continue;
      if (safeSend(client.ws, payload)) {
        client.lastSentSeq = Number(event.seq);
      }
      continue;
    }

    safeSend(client.ws, payload);
  }
}

async function defaultGetMissedBalls(matchId, since) {
  return prisma.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: "asc" }
  });
}

export function attachWebSocketHub(server, { getMissedBalls = defaultGetMissedBalls } = {}) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, url);
    });
  });

  wss.on("connection", async (ws, url) => {
    const matchId = url.searchParams.get("matchId")?.trim();
    if (!matchId) {
      ws.close(1008, "matchId is required");
      return;
    }

    const sinceRaw = url.searchParams.get("since");
    const shouldReplay = sinceRaw !== null;
    let since = 0;
    if (shouldReplay) {
      if (sinceRaw === "" || !/^\d+$/.test(sinceRaw)) {
        ws.close(1008, "Invalid since sequence number");
        return;
      }
      since = Number(sinceRaw);
    }

    const client = {
      ws,
      matchId,
      replaying: shouldReplay,
      lastSentSeq: since,
      buffer: []
    };
    addClient(matchId, client);

    ws.on("close", () => removeClient(matchId, client));
    ws.on("error", () => removeClient(matchId, client));

    if (!shouldReplay) return;

    try {
      const missedBalls = await getMissedBalls(matchId, since);

      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq <= client.lastSentSeq) continue;
        if (safeSend(ws, JSON.stringify(formatBallEvent(ball)))) {
          client.lastSentSeq = ball.seq;
        }
      }

      // Drain buffered events in arrival order, deduplicating balls already sent in replay
      for (const buffered of client.buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (buffered.type === "ball") {
          if (Number(buffered.seq) <= client.lastSentSeq) continue;
          if (safeSend(ws, JSON.stringify(buffered))) {
            client.lastSentSeq = Number(buffered.seq);
          }
        } else {
          safeSend(ws, JSON.stringify(buffered));
        }
      }

      client.buffer = [];
      client.replaying = false;
    } catch (err) {
      console.error("[ws] Replay error:", err);
      client.buffer = [];
      client.replaying = false;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1011, "Replay failed");
      }
    }
  });

  return wss;
}
