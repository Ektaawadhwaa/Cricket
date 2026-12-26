import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { answerMatchQuestion } from "../src/lib/ai.js";
import { createAskRouter } from "../src/routes/ask.js";
import { signToken } from "../src/middleware/auth.js";

function mockGemini(text, status = 200) {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({
      candidates: [{ content: { parts: [{ text }] } }]
    })
  });
}

function makeDeps(category, innings, balls) {
  return {
    apiKey: "test-key",
    fetchImpl: mockGemini(category),
    findInnings: async () => innings,
    findBalls: async (where) => {
      if (where.wicket) return balls.filter((b) => b.wicket);
      if (where.overNumber) return balls.filter((b) => b.overNumber === where.overNumber);
      return balls;
    }
  };
}

test("Ask the Match: score, run rate, wickets, unsupported, invalid category, and no innings", async () => {
  const innings = { id: "inn-1", battingTeam: "India", runs: 104, wickets: 3, legalBalls: 6 };

  assert.match(await answerMatchQuestion("demo", "score?", makeDeps("SCORE", innings, [])), /India are 104\/3 in 1\.0 overs/);
  assert.match(await answerMatchQuestion("demo", "rr?", makeDeps("RUN_RATE", innings, [])), /104\.00 runs per over/);
  assert.match(await answerMatchQuestion("demo", "wickets?", makeDeps("WICKETS", innings, [])), /3 wickets/);
  assert.match(await answerMatchQuestion("demo", "world cup?", makeDeps("UNSUPPORTED", innings, [])), /I can only answer questions about/);
  assert.match(await answerMatchQuestion("demo", "weird?", makeDeps("INVALID_CAT", innings, [])), /I can only answer questions about/);
  assert.match(
    await answerMatchQuestion("demo", "score?", { ...makeDeps("SCORE", null, []) }),
    /No match data is available/
  );
});

test("Ask the Match: TOP_BOWLER credits all 5 bowler dismissals and excludes non-credited ones", async () => {
  const innings = { id: "inn-1", battingTeam: "India", runs: 50, wickets: 10, legalBalls: 12 };
  const balls = [
    { overNumber: 1, batter: "A", bowler: "BowlerOne", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "bowled" },
    { overNumber: 1, batter: "B", bowler: "BowlerOne", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "caught" },
    { overNumber: 1, batter: "C", bowler: "BowlerOne", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "lbw" },
    { overNumber: 2, batter: "D", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "stumped" },
    { overNumber: 2, batter: "E", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "hit wicket" },
    { overNumber: 2, batter: "F", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "run out" },
    { overNumber: 2, batter: "G", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "retired hurt" },
    { overNumber: 2, batter: "H", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "retired out" },
    { overNumber: 2, batter: "I", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "obstructing the field" },
    { overNumber: 2, batter: "J", bowler: "BowlerTwo", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "timed out" }
  ];

  const ans = await answerMatchQuestion("demo", "top bowler?", makeDeps("TOP_BOWLER", innings, balls));
  assert.match(ans, /BowlerOne.*3 wickets/);

  const tiedBalls = [
    { overNumber: 1, batter: "A", bowler: "Bumrah", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "bowled" },
    { overNumber: 1, batter: "B", bowler: "Bumrah", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "caught" },
    { overNumber: 2, batter: "C", bowler: "Siraj", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "lbw" },
    { overNumber: 2, batter: "D", bowler: "Siraj", batterRuns: 0, totalRuns: 0, wicket: true, wicketType: "stumped" }
  ];
  const tiedAns = await answerMatchQuestion("demo", "top bowler?", makeDeps("TOP_BOWLER", innings, tiedBalls));
  assert.match(tiedAns, /2 wickets/);
});

test("Ask the Match: LAST_OVER partial, completed at 6 legal balls, extras, and 0 legal balls", async () => {
  const partialInn = { id: "inn-1", battingTeam: "India", runs: 20, wickets: 0, legalBalls: 8 };
  const partialBalls = [
    { overNumber: 2, batter: "A", bowler: "X", batterRuns: 0, totalRuns: 1, wicket: false },
    { overNumber: 2, batter: "A", bowler: "X", batterRuns: 4, totalRuns: 5, wicket: false },
    { overNumber: 2, batter: "A", bowler: "X", batterRuns: 1, totalRuns: 1, wicket: false }
  ];
  assert.match(
    await answerMatchQuestion("demo", "last over?", makeDeps("LAST_OVER", partialInn, partialBalls)),
    /In over 2, 7 runs and 0 wickets have been recorded across 3 deliveries/
  );

  const completedOverInn = { id: "inn-1", battingTeam: "India", runs: 10, wickets: 1, legalBalls: 6 };
  const over1Balls = [
    { overNumber: 1, batter: "A", bowler: "X", batterRuns: 6, totalRuns: 6, wicket: false },
    { overNumber: 1, batter: "A", bowler: "X", batterRuns: 4, totalRuns: 4, wicket: true }
  ];
  assert.match(
    await answerMatchQuestion("demo", "last over?", makeDeps("LAST_OVER", completedOverInn, over1Balls)),
    /In over 1, 10 runs and 1 wicket/
  );

  const zeroInn = { id: "inn-1", battingTeam: "India", runs: 0, wickets: 0, legalBalls: 0 };
  assert.match(
    await answerMatchQuestion("demo", "last over?", makeDeps("LAST_OVER", zeroInn, [])),
    /Over 1 has not started yet/
  );
});

test("Ask the Match: over N uses the requested current-innings over and refuses missing over", async () => {
  const innings = { id: "inn-1", inningsNumber: 1, battingTeam: "India", runs: 28, wickets: 1, legalBalls: 12 };
  const balls = [
    { overNumber: 1, totalRuns: 3, wicket: false },
    { overNumber: 1, totalRuns: 4, wicket: true },
    { overNumber: 2, totalRuns: 7, wicket: false }
  ];
  assert.match(
    await answerMatchQuestion("demo", "How many runs in over 1?", makeDeps("LAST_OVER", innings, balls)),
    /In over 1, 7 runs and 1 wicket/
  );
  assert.match(
    await answerMatchQuestion("demo", "What happened in over 3?", makeDeps("UNSUPPORTED", innings, balls)),
    /Over 3 has not started yet/
  );
  assert.match(
    await answerMatchQuestion("demo", "What happened in over 0?", makeDeps("LAST_OVER", innings, balls)),
    /Over numbers start at 1/
  );
});

test("Ask the Match: refuses past innings and past matches instead of substituting current figures", async () => {
  const innings = { id: "inn-2", inningsNumber: 2, battingTeam: "Australia", runs: 20, wickets: 1, legalBalls: 8 };
  const deps = makeDeps("SCORE", innings, []);
  assert.match(await answerMatchQuestion("demo", "What was the score in the previous innings?", deps), /only answer questions about the current match and innings/);
  assert.match(await answerMatchQuestion("demo", "What was the score in innings 1?", deps), /only answer questions about the current match and innings/);
  assert.match(await answerMatchQuestion("demo", "What was the score in the last match?", deps), /only answer questions about the current match and innings/);
});

test("Ask the Match: TOP_SCORER and keyword PLAYER_RUNS use batterRuns", async () => {
  const innings = { id: "inn-1", battingTeam: "India", runs: 12, wickets: 0, legalBalls: 4 };
  const balls = [
    { overNumber: 1, batter: "BatterA", bowler: "X", batterRuns: 0, totalRuns: 5, wicket: false },
    { overNumber: 1, batter: "BatterB", bowler: "X", batterRuns: 4, totalRuns: 4, wicket: false }
  ];
  assert.match(
    await answerMatchQuestion("demo", "top scorer?", makeDeps("TOP_SCORER", innings, balls)),
    /BatterB is the top scorer.*4 runs/
  );

  const zeroBalls = [{ overNumber: 1, batter: "BatterA", bowler: "X", batterRuns: 0, totalRuns: 0, wicket: false }];
  assert.match(
    await answerMatchQuestion("demo", "top scorer?", makeDeps("TOP_SCORER", innings, zeroBalls)),
    /BatterA is the top scorer.*0 runs/
  );

  const playerRuns = await answerMatchQuestion(
    "demo",
    "How many runs did Kohli score?",
    {
      apiKey: "",
      findInnings: async () => innings,
      findBalls: async () => [
        { batter: "Virat Kohli", batterRuns: 4 },
        { batter: "Virat Kohli", batterRuns: 2 },
        { batter: "Rohit Sharma", batterRuns: 1 }
      ]
    }
  );
  assert.equal(playerRuns, "Virat Kohli has scored 6 runs in the current innings.");
});

test("Ask the Match: keyword fallback answers stored facts when Gemini is unavailable", async () => {
  const innings = { id: "inn-1", battingTeam: "India", runs: 104, wickets: 3, legalBalls: 6 };
  let inningsLookups = 0;
  const dependencies = {
    findInnings: async () => { inningsLookups += 1; return innings; },
    findBalls: async () => []
  };

  const cases = [
    { apiKey: "", fetchImpl: mockGemini("SCORE") },
    { apiKey: "k", fetchImpl: mockGemini("quota", 429) },
    { apiKey: "k", fetchImpl: mockGemini("err", 500) },
    { apiKey: "k", fetchImpl: async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; } },
    { apiKey: "k", fetchImpl: async () => { throw new Error("ECONNREFUSED"); } }
  ];

  for (const c of cases) {
    const answer = await answerMatchQuestion(
      "demo",
      "What is the score?",
      { ...c, ...dependencies }
    );
    assert.match(answer, /India are 104\/3 in 1\.0 overs/);
  }
  assert.equal(inningsLookups, cases.length);

  const refusal = await answerMatchQuestion(
    "demo",
    "What is the weather tomorrow?",
    { apiKey: "", ...dependencies }
  );
  assert.match(refusal, /I can only answer questions about/);
});

test("Ask the Match: classifier uses a 5 second provider timeout and supports CURRENT_OVER", async () => {
  let timeoutMs;
  const answer = await answerMatchQuestion("demo", "What is the score?", {
    apiKey: "test-key",
    fetchImpl: mockGemini("SCORE"),
    timeoutImpl: (value) => { timeoutMs = value; return AbortSignal.timeout(value); },
    findInnings: async () => ({ id: "inn-1", inningsNumber: 1, battingTeam: "India", runs: 12, wickets: 0, legalBalls: 6 }),
    findBalls: async () => []
  });
  assert.match(answer, /India are 12\/0/);
  assert.equal(timeoutMs, 5000);

  const curOver = await answerMatchQuestion("demo", "What happened this over?", {
    apiKey: "test-key",
    fetchImpl: mockGemini("CURRENT_OVER"),
    findInnings: async () => ({ id: "inn-1", inningsNumber: 1, battingTeam: "India", runs: 18, wickets: 0, legalBalls: 8, status: "LIVE" }),
    findBalls: async (where) => where.overNumber === 2 ? [{ totalRuns: 4, wicket: false }, { totalRuns: 2, wicket: false }] : []
  });
  assert.match(curOver, /In over 2, 6 runs and 0 wickets/);
});

test("Ask route: 10 requests per 30s per user, 11th returns 429, independent users, unauth returns 401", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api/matches", createAskRouter({
    answer: async () => "India are 12/0 in 1.0 overs."
  }));

  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const tokenA = signToken({ id: "user-a", email: "a@test.com", name: "A", role: "FAN" });
  const tokenB = signToken({ id: "user-b", email: "b@test.com", name: "B", role: "FAN" });

  // Unauthenticated cannot bypass auth
  const unauth = await fetch(`${base}/api/matches/demo/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "score?" })
  });
  assert.equal(unauth.status, 401);

  // User A: 10 requests succeed, 11th returns 429
  for (let i = 0; i < 10; i += 1) {
    const res = await fetch(`${base}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ question: "score?" })
    });
    assert.equal(res.status, 200);
  }
  const eleventh = await fetch(`${base}/api/matches/demo/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ question: "score?" })
  });
  assert.equal(eleventh.status, 429);

  // User B has an independent limit and still gets 200
  const userB = await fetch(`${base}/api/matches/demo/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenB}` },
    body: JSON.stringify({ question: "score?" })
  });
  assert.equal(userB.status, 200);
});
