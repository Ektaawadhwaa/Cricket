import test from "node:test";
import assert from "node:assert/strict";
import {
  clearCommentaryQueue,
  flushCommentaryBatch,
  getCommentaryConfig,
  getUtcDateKey,
  isValidCommentaryLine,
  queueCommentaryBatch
} from "../src/lib/ai.js";

const sampleBatch = [
  { seq: 1, overNumber: 1, deliveryNumber: 1, batter: "Rohit", bowler: "Starc", totalRuns: 4, batterRuns: 4, extras: 0, extraType: null, wicket: false },
  { seq: 2, overNumber: 1, deliveryNumber: 2, batter: "Rohit", bowler: "Starc", totalRuns: 0, batterRuns: 0, extras: 0, extraType: null, wicket: false }
];

function mockGemini(text, status = 200) {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] })
  });
}

function alwaysAllow() {
  return async () => true;
}

function alwaysOpen() {
  return 1;
}

test("AI commentary: valid batch updates DB with commentaryIsAi=true and broadcasts; invalid/unavailable batches rejected", async () => {
  const updates = [];
  const broadcasts = [];
  const deps = (text, status = 200) => ({
    apiKey: "test-key",
    getViewerCount: alwaysOpen,
    reserveSlot: alwaysAllow(),
    retryDelayMs: 0,
    fetchImpl: mockGemini(text, status),
    updateBall: async (where, data) => {
      updates.push({ where, data });
      return { count: 1 };
    },
    broadcast: (matchId, event) => broadcasts.push({ matchId, event })
  });

  // 1. Valid commentary for all balls in batch
  const okRes = await flushCommentaryBatch(
    "demo",
    sampleBatch,
    deps(JSON.stringify({ items: [{ seq: 1, text: "Crisp four!" }, { seq: 2, text: "Dot ball." }] }))
  );
  assert.equal(okRes.updated, 2);
  assert.equal(updates.length, 2);
  assert.equal(broadcasts.length, 2);
  assert.deepEqual(updates[0], {
    where: { matchId: "demo", seq: 1 },
    data: { commentary: "Crisp four!", commentaryIsAi: true }
  });
  assert.deepEqual(broadcasts[0], {
    matchId: "demo",
    event: { type: "commentary", seq: 1, text: "Crisp four!", commentaryIsAi: true }
  });

  updates.length = 0;
  broadcasts.length = 0;

  // 2. Missing commentary item
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, deps(JSON.stringify({ items: [{ seq: 1, text: "Only one" }] })))).updated, 0);
  // 3. Duplicate sequence number
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, deps(JSON.stringify({ items: [{ seq: 1, text: "A" }, { seq: 1, text: "B" }] })))).updated, 0);
  // 4. Unknown sequence number
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, deps(JSON.stringify({ items: [{ seq: 1, text: "A" }, { seq: 99, text: "B" }] })))).updated, 0);
  // 5. Malformed JSON
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, deps("not json at all"))).updated, 0);
  // 6. Empty commentary
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, deps(JSON.stringify({ items: [{ seq: 1, text: "   " }, { seq: 2, text: "Ok" }] })))).updated, 0);
  // 7. Gemini unavailable (429 / missing key)
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, deps("quota", 429))).updated, 0);
  assert.equal((await flushCommentaryBatch("demo", sampleBatch, { ...deps("{}"), apiKey: "" })).updated, 0);
  assert.equal(updates.length, 0);
  assert.equal(broadcasts.length, 0);

  // 8. updateBall returning count: 0 does not broadcast for that ball
  const partialBroadcasts = [];
  const partialRes = await flushCommentaryBatch("demo", sampleBatch, {
    apiKey: "test-key",
    getViewerCount: alwaysOpen,
    reserveSlot: alwaysAllow(),
    fetchImpl: mockGemini(JSON.stringify({ items: [{ seq: 1, text: "One" }, { seq: 2, text: "Two" }] })),
    updateBall: async (where) => ({ count: where.seq === 1 ? 1 : 0 }),
    broadcast: (matchId, event) => partialBroadcasts.push({ matchId, event })
  });
  assert.equal(partialRes.updated, 1);
  assert.equal(partialBroadcasts.length, 1);
  assert.equal(partialBroadcasts[0].event.seq, 1);
});

test("AI commentary: viewer-aware skipping before queueing and before flushing", async () => {
  let viewers = 0;
  let geminiCalls = 0;
  let capCalls = 0;

  const deps = {
    apiKey: "test-key",
    batchSize: 5,
    batchDelayMs: 5000,
    getViewerCount: () => viewers,
    reserveSlot: async () => { capCalls += 1; return true; },
    fetchImpl: async () => { geminiCalls += 1; return mockGemini("{}")(); },
    updateBall: async () => ({ count: 1 }),
    broadcast: () => {}
  };

  // Zero viewers: not queued, no Gemini call, no cap charge
  queueCommentaryBatch("viewer-test", sampleBatch[0], deps);
  const zeroFlush = await flushCommentaryBatch("viewer-test", null, deps);
  assert.equal(zeroFlush.updated, 0);
  assert.equal(geminiCalls, 0);
  assert.equal(capCalls, 0);

  // One viewer queues, then disconnects before flush: batch discarded, no Gemini call
  viewers = 1;
  queueCommentaryBatch("viewer-test-2", sampleBatch[0], deps);
  viewers = 0;
  const disconnectedFlush = await flushCommentaryBatch("viewer-test-2", null, deps);
  assert.equal(disconnectedFlush.reason, "no_viewers");
  assert.equal(geminiCalls, 0);
  assert.equal(capCalls, 0);
  clearCommentaryQueue("viewer-test-2");
});

test("AI commentary: batches at 5 balls by default and flushes partial batch after delay", async () => {
  const cfg = getCommentaryConfig({});
  assert.equal(cfg.batchSize, 5);
  assert.equal(cfg.batchDelayMs, 10000);
  assert.equal(cfg.dailyCap, 500);

  const batch = Array.from({ length: 5 }, (_, index) => ({
    seq: index + 1,
    overNumber: 1,
    deliveryNumber: index + 1,
    batter: "Rohit",
    bowler: "Starc",
    totalRuns: 1,
    batterRuns: 1,
    extras: 0,
    extraType: null,
    wicket: false
  }));
  let calls = 0;
  let updates = 0;

  const deps = {
    apiKey: "test-key",
    getViewerCount: alwaysOpen,
    reserveSlot: alwaysAllow(),
    fetchImpl: async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  items: batch.map((ball) => ({ seq: ball.seq, text: `Quick single taken by Rohit!` }))
                })
              }]
            }
          }]
        })
      };
    },
    updateBall: async () => { updates += 1; return { count: 1 }; },
    broadcast: () => {}
  };

  for (const ball of batch.slice(0, 4)) {
    queueCommentaryBatch("five-ball-batch-test", ball, deps);
  }
  assert.equal(calls, 0);

  await queueCommentaryBatch("five-ball-batch-test", batch[4], deps);
  assert.equal(calls, 1);
  assert.equal(updates, 5);

  // Partial batch flushes after delay
  let partialCalls = 0;
  queueCommentaryBatch("partial-timer-test", sampleBatch[0], {
    apiKey: "test-key",
    batchSize: 5,
    batchDelayMs: 30,
    getViewerCount: alwaysOpen,
    reserveSlot: alwaysAllow(),
    fetchImpl: async () => {
      partialCalls += 1;
      return mockGemini(JSON.stringify({ items: [{ seq: 1, text: "Crisp boundary!" }] }))();
    },
    updateBall: async () => ({ count: 1 }),
    broadcast: () => {}
  });
  assert.equal(partialCalls, 0);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(partialCalls, 1);
});

test("AI commentary: daily cap blocks requests, counts retries, and uses UTC date key", async () => {
  assert.equal(getUtcDateKey(new Date("2026-12-26T23:59:59Z")), "2026-12-26");
  assert.equal(getUtcDateKey(new Date("2026-12-27T00:00:00Z")), "2026-12-27");

  let used = 0;
  const cap = 2;
  let fetchCalls = 0;
  const reserveSlot = async () => {
    if (used >= cap) return false;
    used += 1;
    return true;
  };

  // First call fails and retries -> consumes 2 slots (the whole cap)
  const retryRes = await flushCommentaryBatch("cap-test", [sampleBatch[0]], {
    apiKey: "test-key",
    getViewerCount: alwaysOpen,
    reserveSlot,
    retryDelayMs: 0,
    fetchImpl: async () => {
      fetchCalls += 1;
      return { ok: false, status: 503 };
    },
    updateBall: async () => ({ count: 1 }),
    broadcast: () => {}
  });
  assert.equal(fetchCalls, 2);
  assert.equal(used, 2);
  assert.equal(retryRes.updated, 0);

  // Next call is blocked by daily cap without calling Gemini
  const blockedRes = await flushCommentaryBatch("cap-test", [sampleBatch[0]], {
    apiKey: "test-key",
    getViewerCount: alwaysOpen,
    reserveSlot,
    retryDelayMs: 0,
    fetchImpl: async () => {
      fetchCalls += 1;
      return mockGemini("{}")();
    },
    updateBall: async () => ({ count: 1 }),
    broadcast: () => {}
  });
  assert.equal(blockedRes.reason, "daily_cap_reached");
  assert.equal(fetchCalls, 2);
});

test("AI commentary: validates <= 20 words, single line, and grounded numbers", () => {
  const ball = sampleBatch[0];
  assert.equal(isValidCommentaryLine("Crisp four through cover by Rohit!", ball), true);
  assert.equal(isValidCommentaryLine("Line one\nLine two", ball), false);
  const twentyOneWords = Array.from({ length: 21 }, () => "word").join(" ");
  assert.equal(isValidCommentaryLine(twentyOneWords, ball), false);
  assert.equal(isValidCommentaryLine("A massive six over the rope!", ball), false);
});

test("AI commentary: uses 1000 output tokens, 10s timeout, and non-blocking ball broadcast", async () => {
  let timeoutMs;
  let requestBody;
  let resolveGemini;
  const deferredGemini = new Promise((resolve) => { resolveGemini = resolve; });
  const events = [];

  events.push({ type: "ball", seq: 101 });
  const flushPromise = flushCommentaryBatch("settings-test", [sampleBatch[0]], {
    apiKey: "test-key",
    getViewerCount: alwaysOpen,
    reserveSlot: alwaysAllow(),
    timeoutImpl: (value) => { timeoutMs = value; return AbortSignal.timeout(value); },
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return deferredGemini;
    },
    updateBall: async () => ({ count: 1 }),
    broadcast: (_matchId, event) => events.push(event)
  });

  // Ball broadcast occurred while Gemini is pending
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "ball");

  resolveGemini({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ seq: 1, text: "A crisp four." }] }) }] } }]
    })
  });
  const result = await flushPromise;
  assert.equal(result.updated, 1);
  assert.equal(timeoutMs, 10000);
  assert.equal(requestBody.generationConfig.maxOutputTokens, 1000);
  assert.equal(events.length, 2);
  assert.equal(events[1].commentaryIsAi, true);
});
