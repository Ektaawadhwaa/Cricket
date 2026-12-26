import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma.js";
import {
  generateInningsSummary,
  reserveDailyCommentarySlot
} from "../src/lib/ai.js";

test("AI integration: atomic daily cap concurrency, commentaryIsAi persistence, and idempotent innings summary", async (t) => {
  const testDateKey = "2099-12-31";
  const matchId = `ai-int-${Date.now()}`;

  t.after(async () => {
    await prisma.aiDailyUsage.deleteMany({ where: { dateKey: testDateKey } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.$disconnect();
  });

  // 1. Concurrent daily cap reservations cannot exceed cap = 3
  const results = await Promise.all(
    Array.from({ length: 8 }, () => reserveDailyCommentarySlot({ cap: 3, dateKey: testDateKey }))
  );
  const allowedCount = results.filter(Boolean).length;
  assert.equal(allowedCount, 3);
  const usageRow = await prisma.aiDailyUsage.findUnique({ where: { dateKey: testDateKey } });
  assert.equal(usageRow.count, 3);

  // 2. Ball.commentaryIsAi defaults to false (template commentary)
  await prisma.match.create({
    data: { id: matchId, teamA: "India", teamB: "Australia", status: "LIVE", lastSeq: 1 }
  });
  const innings = await prisma.innings.create({
    data: {
      matchId,
      inningsNumber: 1,
      battingTeam: "India",
      bowlingTeam: "Australia",
      runs: 4,
      wickets: 0,
      legalBalls: 1,
      status: "COMPLETED"
    }
  });
  const ball = await prisma.ball.create({
    data: {
      matchId,
      inningsId: innings.id,
      seq: 1,
      overNumber: 1,
      deliveryNumber: 1,
      legalBall: true,
      batter: "Rohit Sharma",
      bowler: "Mitchell Starc",
      batterRuns: 4,
      extras: 0,
      totalRuns: 4,
      commentary: "Template line"
    }
  });
  assert.equal(ball.commentaryIsAi, false);

  // Updating with validated AI commentary sets commentaryIsAi = true
  await prisma.ball.updateMany({
    where: { matchId, seq: 1 },
    data: { commentary: "AI line", commentaryIsAi: true }
  });
  const reloadedBall = await prisma.ball.findUnique({ where: { id: ball.id } });
  assert.equal(reloadedBall.commentary, "AI line");
  assert.equal(reloadedBall.commentaryIsAi, true);

  // 3. Innings summary persists and second call does not overwrite
  const first = await generateInningsSummary(innings.id, {
    apiKey: "",
    broadcast: () => {}
  });
  assert.equal(first.created, true);
  assert.match(first.summary, /India 4\/0/);

  const second = await generateInningsSummary(innings.id, {
    apiKey: "",
    broadcast: () => {}
  });
  assert.equal(second.created, false);
  assert.equal(second.summary, first.summary);

  const reloadedInnings = await prisma.innings.findUnique({ where: { id: innings.id } });
  assert.equal(reloadedInnings.summary, first.summary);
});
