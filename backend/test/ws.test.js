import test from "node:test";
import assert from "node:assert/strict";
import http from "http";
import WebSocket from "ws";
import { attachWebSocketHub, broadcastToMatch } from "../src/ws/hub.js";

function makeBall(seq, runs = 1) {
  return {
    seq,
    overNumber: 1,
    deliveryNumber: ((seq - 1) % 6) + 1,
    legalBall: true,
    extraType: null,
    totalRuns: runs,
    batterRuns: runs,
    extras: 0,
    wicket: false,
    wicketType: null,
    batter: "Virat Kohli",
    bowler: "Pat Cummins",
    commentary: `Ball ${seq}`
  };
}

function connectWs(url) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    const messages = [];
    let closeInfo = null;
    ws.on("message", (data) => messages.push(JSON.parse(data.toString())));
    ws.on("close", (code, reason) => { closeInfo = { code, reason: reason.toString() }; });
    ws.on("open", () => resolve({ ws, messages, getClose: () => closeInfo }));
  });
}

function waitForClose(ws) {
  return new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) return resolve(null);
    ws.once("close", (code, reason) => resolve({ code, reason: reason.toString() }));
  });
}

test("WebSocket hub: validation, replay failure 1011 + recovery, replay-to-live ordering, and isolation", async (t) => {
  let replayGate = null;
  let shouldFailReplay = false;
  const store = {
    demo: [makeBall(1), makeBall(2), makeBall(3)]
  };

  const server = http.createServer();
  const wss = attachWebSocketHub(server, {
    getMissedBalls: async (matchId, since) => {
      if (replayGate) await replayGate;
      if (shouldFailReplay) throw new Error("Simulated DB failure");
      return (store[matchId] || []).filter((b) => b.seq > since);
    }
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  t.after(() => {
    wss.close();
    server.close();
  });

  // 1. Invalid matchId or malformed since -> close code 1008
  const badMatch = await connectWs(`ws://localhost:${port}/ws?since=0`);
  const badMatchClose = await waitForClose(badMatch.ws);
  assert.equal(badMatchClose.code, 1008);

  const badSince = await connectWs(`ws://localhost:${port}/ws?matchId=demo&since=abc`);
  const badSinceClose = await waitForClose(badSince.ws);
  assert.equal(badSinceClose.code, 1008);

  // 2. Replay failure -> close code 1011, then reconnect recovers
  shouldFailReplay = true;
  const failingClient = await connectWs(`ws://localhost:${port}/ws?matchId=demo&since=0`);
  const failClose = await waitForClose(failingClient.ws);
  assert.equal(failClose.code, 1011);

  shouldFailReplay = false;
  const recovered = await connectWs(`ws://localhost:${port}/ws?matchId=demo&since=0`);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(recovered.messages.map((m) => m.seq), [1, 2, 3]);
  recovered.ws.close();

  // 3. Replay-to-live race condition: live balls arrive while replay is in-flight
  let releaseReplay;
  replayGate = new Promise((resolve) => { releaseReplay = resolve; });

  const c1 = await connectWs(`ws://localhost:${port}/ws?matchId=demo&since=1`);
  broadcastToMatch("demo", { type: "ball", seq: 3, runs: 1 });
  broadcastToMatch("demo", { type: "ball", seq: 4, runs: 4 });
  broadcastToMatch("demo", { type: "ball", seq: 5, runs: 6 });

  releaseReplay();
  replayGate = null;
  await new Promise((r) => setTimeout(r, 80));

  assert.deepEqual(c1.messages.map((m) => m.seq), [2, 3, 4, 5]);

  // 4. Multi-client broadcast & match isolation
  const c2 = await connectWs(`ws://localhost:${port}/ws?matchId=demo&since=5`);
  const cOther = await connectWs(`ws://localhost:${port}/ws?matchId=other&since=0`);
  await new Promise((r) => setTimeout(r, 50));

  broadcastToMatch("demo", { type: "ball", seq: 6, runs: 2 });
  broadcastToMatch("other", { type: "ball", seq: 1, runs: 4 });
  await new Promise((r) => setTimeout(r, 50));

  assert.deepEqual(c1.messages.map((m) => m.seq), [2, 3, 4, 5, 6]);
  assert.deepEqual(c2.messages.map((m) => m.seq), [6]);
  assert.deepEqual(cOther.messages.map((m) => m.seq), [1]);

  c1.ws.close();
  c2.ws.close();
  cOther.ws.close();
});
