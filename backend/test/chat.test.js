import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { moderateChatMessage } from "../src/lib/ai.js";
import { createChatRouter } from "../src/routes/chat.js";
import { signToken } from "../src/middleware/auth.js";

function mockGeminiResponse(text, status = 200) {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({
      candidates: [{ content: { parts: [{ text }] } }]
    })
  });
}

test("chat moderation: allow, block, word-boundary threats, and granular 503 cases", async () => {
  const allowRes = await moderateChatMessage("I hope India wins", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("ALLOW")
  });
  assert.deepEqual(allowRes, { allowed: true, unavailable: false });

  // Word-boundary: "skys" should not trigger "kys"
  const safeWordRes = await moderateChatMessage("Look at the blue skys above the stadium", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("ALLOW")
  });
  assert.deepEqual(safeWordRes, { allowed: true, unavailable: false });

  // Genuine "kys" and multi-whitespace "kill   yourself" threats
  const kysRes = await moderateChatMessage("go kys now", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("ALLOW")
  });
  assert.deepEqual(kysRes, { allowed: false, unavailable: false, reason: "severe_threat" });

  const multiSpaceThreat = await moderateChatMessage("kill\t  yourself", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("ALLOW")
  });
  assert.deepEqual(multiSpaceThreat, { allowed: false, unavailable: false, reason: "severe_threat" });

  const blockRes = await moderateChatMessage("You are a worthless piece of trash", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("BLOCK")
  });
  assert.deepEqual(blockRes, { allowed: false, unavailable: false, reason: "ai_moderation" });

  const quotaRes = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("quota", 429)
  });
  assert.deepEqual(quotaRes, { allowed: false, unavailable: true, reason: "quota_exceeded" });

  const auth401Res = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("unauthorized", 401)
  });
  assert.deepEqual(auth401Res, { allowed: false, unavailable: true, reason: "invalid_api_key" });

  const auth403Res = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("forbidden", 403)
  });
  assert.deepEqual(auth403Res, { allowed: false, unavailable: true, reason: "provider_forbidden" });

  const httpErrRes = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("error", 500)
  });
  assert.deepEqual(httpErrRes, { allowed: false, unavailable: true, reason: "http_error" });

  const timeoutRes = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: async () => {
      const err = new Error("Timed out");
      err.name = "TimeoutError";
      throw err;
    }
  });
  assert.deepEqual(timeoutRes, { allowed: false, unavailable: true, reason: "timeout" });

  const networkErrRes = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: async () => { throw new Error("ECONNREFUSED"); }
  });
  assert.deepEqual(networkErrRes, { allowed: false, unavailable: true, reason: "network_error" });

  const missingKeyRes = await moderateChatMessage("Hello", {
    apiKey: "",
    fetchImpl: mockGeminiResponse("ALLOW")
  });
  assert.deepEqual(missingKeyRes, { allowed: false, unavailable: true, reason: "missing_api_key" });

  const malformedRes = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ candidates: [] }) })
  });
  assert.deepEqual(malformedRes, { allowed: false, unavailable: true, reason: "invalid_response" });

  const ambiguousRes = await moderateChatMessage("Hello", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("MAYBE")
  });
  assert.deepEqual(ambiguousRes, { allowed: false, unavailable: true, reason: "ambiguous_response" });
});

test("chat moderation: uses an 8 second provider timeout", async () => {
  let timeoutMs;
  const result = await moderateChatMessage("A safe synthetic message", {
    apiKey: "test-key",
    fetchImpl: mockGeminiResponse("ALLOW"),
    timeoutImpl: (value) => { timeoutMs = value; return AbortSignal.timeout(value); }
  });
  assert.equal(result.allowed, true);
  assert.equal(timeoutMs, 8000);
});

test("chat route: 503 unavailable, 422 blocked, and 201 allowed with DB + WS", async (t) => {
  let mode = "unavailable";
  let dbCalls = 0;
  let wsCalls = 0;

  const app = express();
  app.use(express.json());
  app.use("/api/matches", createChatRouter({
    moderate: async () => {
      if (mode === "throws") throw new Error("Unexpected crash");
      if (mode === "unavailable") return { allowed: false, unavailable: true, reason: "timeout" };
      if (mode === "blocked") return { allowed: false, unavailable: false, reason: "ai_moderation" };
      return { allowed: true, unavailable: false };
    },
    createMessage: async (data) => {
      dbCalls += 1;
      return { id: "msg-1", name: data.name, text: data.text, createdAt: new Date().toISOString() };
    },
    broadcast: () => { wsCalls += 1; }
  }));

  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const token = signToken({ id: "u1", email: "fan@test.com", name: "Fan", role: "FAN" });

  // 1. Unavailable -> 503, no DB, no WS
  mode = "unavailable";
  const r503 = await fetch(`${base}/api/matches/demo/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "Go India!" })
  });
  assert.equal(r503.status, 503);
  assert.equal(dbCalls, 0);
  assert.equal(wsCalls, 0);

  // 1b. Moderation throws -> 503, no DB, no WS
  mode = "throws";
  const rThrows = await fetch(`${base}/api/matches/demo/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "Go India!" })
  });
  assert.equal(rThrows.status, 503);
  assert.equal(dbCalls, 0);
  assert.equal(wsCalls, 0);

  // 2. Blocked -> 422, no DB, no WS
  mode = "blocked";
  const r422 = await fetch(`${base}/api/matches/demo/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "Abusive text" })
  });
  assert.equal(r422.status, 422);
  assert.equal(dbCalls, 0);
  assert.equal(wsCalls, 0);

  // 3. Allowed -> 201, DB + WS called once
  mode = "allowed";
  const r201 = await fetch(`${base}/api/matches/demo/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "Great shot!" })
  });
  assert.equal(r201.status, 201);
  assert.equal(dbCalls, 1);
  assert.equal(wsCalls, 1);
});
