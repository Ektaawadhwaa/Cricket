import test from "node:test";
import assert from "node:assert/strict";
import { generateInningsSummary, selectInningsHighlights } from "../src/lib/ai.js";

test("Innings summary: selects 3 deterministic highlights, validates numbers, and falls back safely", async () => {
  const innings = {
    id: "inn-1",
    matchId: "demo",
    inningsNumber: 1,
    battingTeam: "India",
    bowlingTeam: "Australia",
    runs: 18,
    wickets: 2,
    legalBalls: 12,
    summary: null
  };
  const balls = [
    { overNumber: 1, batter: "Rohit Sharma", bowler: "Mitchell Starc", batterRuns: 4, totalRuns: 4, wicket: false, wicketType: null },
    { overNumber: 1, batter: "Rohit Sharma", bowler: "Mitchell Starc", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "bowled" },
    { overNumber: 2, batter: "Virat Kohli", bowler: "Pat Cummins", batterRuns: 6, totalRuns: 6, wicket: false, wicketType: null },
    { overNumber: 2, batter: "Virat Kohli", bowler: "Pat Cummins", batterRuns: 4, totalRuns: 4, wicket: false, wicketType: null },
    { overNumber: 2, batter: "Virat Kohli", bowler: "Pat Cummins", batterRuns: 4, totalRuns: 4, wicket: true, wicketType: "run out" }
  ];

  const highlights = selectInningsHighlights(innings, balls);
  assert.equal(highlights.length, 3);
  assert.match(highlights[0], /Virat Kohli top-scored with 14 runs/);
  assert.match(highlights[1], /Mitchell Starc took 1 wicket/); // run out excluded
  assert.match(highlights[2], /over 2 with 14 runs/);

  // 1. Valid Gemini wording accepted, saved, and broadcast
  const saved = [];
  const broadcasts = [];
  const okRes = await generateInningsSummary("inn-1", {
    apiKey: "test-key",
    findInnings: async () => innings,
    findBalls: async () => balls,
    saveSummary: async (id, summary) => { saved.push({ id, summary }); return { count: 1 }; },
    broadcast: (matchId, event) => broadcasts.push({ matchId, event }),
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "India posted 18/2 in 2.0 overs. Virat Kohli top-scored with 14 runs and Mitchell Starc took 1 wicket." }] } }]
      })
    })
  });
  assert.equal(okRes.created, true);
  assert.equal(saved.length, 1);
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].event.type, "inningsSummary");

  // 2. Unsupported number (invented "99") falls back to deterministic plain-text summary
  const fallbackSaved = [];
  const inventedRes = await generateInningsSummary("inn-1", {
    apiKey: "test-key",
    findInnings: async () => innings,
    findBalls: async () => balls,
    saveSummary: async (id, summary) => { fallbackSaved.push({ id, summary }); return { count: 1 }; },
    broadcast: () => {},
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "India smashed 99 runs in a thriller!" }] } }]
      })
    })
  });
  assert.match(inventedRes.summary, /India 18\/2 \(2\.0 ov\)/);
  assert.doesNotMatch(inventedRes.summary, /99/);

  // 3. Provider failure uses deterministic fallback
  const failRes = await generateInningsSummary("inn-1", {
    apiKey: "test-key",
    findInnings: async () => innings,
    findBalls: async () => balls,
    saveSummary: async () => ({ count: 1 }),
    broadcast: () => {},
    fetchImpl: async () => ({ ok: false, status: 503 })
  });
  assert.match(failRes.summary, /India 18\/2 \(2\.0 ov\)/);

  // 4. Duplicate completion (summary already saved) does not call Gemini or broadcast
  let dupGeminiCalls = 0;
  let dupBroadcasts = 0;
  const dupRes = await generateInningsSummary("inn-1", {
    apiKey: "test-key",
    findInnings: async () => ({ ...innings, summary: "Existing summary" }),
    findBalls: async () => balls,
    saveSummary: async () => ({ count: 0 }),
    broadcast: () => { dupBroadcasts += 1; },
    fetchImpl: async () => { dupGeminiCalls += 1; return { ok: true, status: 200 }; }
  });
  assert.equal(dupRes.created, false);
  assert.equal(dupRes.summary, "Existing summary");
  assert.equal(dupGeminiCalls, 0);
  assert.equal(dupBroadcasts, 0);
});
