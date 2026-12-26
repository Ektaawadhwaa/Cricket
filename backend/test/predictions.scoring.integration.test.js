
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma.js";
import { scoreCompletedOver } from "../src/simulator/demoSimulator.js";

test("PostgreSQL: partial-over scoring awards 10, 3, and 0 points and is idempotent", async () => {
  const suffix = randomUUID();
  const matchId = `scoring-test-${suffix}`;

  const users = [];
  let match;
  let innings;

  try {
    // Create three temporary FAN users.
    for (let i = 0; i < 3; i++) {
      users.push(
        await prisma.user.create({
          data: {
            email: `scoring-${i}-${suffix}@example.test`,
            name: `Scoring Test ${i}`,
            passwordHash: "not-a-real-password-hash",
            role: "FAN"
          }
        })
      );
    }

    // Create a separate test match.
    match = await prisma.match.create({
      data: {
        id: matchId,
        teamA: "Test A",
        teamB: "Test B",
        status: "LIVE",
        lastSeq: 0
      }
    });

    innings = await prisma.innings.create({
      data: {
        matchId,
        inningsNumber: 1,
        battingTeam: "Test A",
        bowlingTeam: "Test B",
        runs: 4,
        wickets: 0,
        legalBalls: 2,
        status: "COMPLETED"
      }
    });

    // Two persisted deliveries.
    // Total runs = 4 + 0 = 4.
    // Actual bucket = ZERO_TO_FIVE.
    await prisma.ball.createMany({
      data: [
        {
          matchId,
          inningsId: innings.id,
          seq: 1,
          overNumber: 1,
          deliveryNumber: 1,
          legalBall: true,
          batter: "Test Batter",
          bowler: "Test Bowler",
          batterRuns: 4,
          extras: 0,
          totalRuns: 4,
          wicket: false
        },
        {
          matchId,
          inningsId: innings.id,
          seq: 2,
          overNumber: 1,
          deliveryNumber: 2,
          legalBall: true,
          batter: "Test Batter",
          bowler: "Test Bowler",
          batterRuns: 0,
          extras: 0,
          totalRuns: 0,
          wicket: false
        }
      ]
    });

    // Exact = 10, adjacent = 3, non-adjacent = 0.
    const buckets = [
      "ZERO_TO_FIVE",
      "SIX_TO_TEN",
      "ELEVEN_PLUS"
    ];

    for (let i = 0; i < users.length; i++) {
      await prisma.prediction.create({
        data: {
          userId: users[i].id,
          matchId,
          innings: 1,
          over: 1,
          bucket: buckets[i]
        }
      });
    }

    // First scoring attempt.
    await scoreCompletedOver(matchId, innings.id, 1);

    const scored = await prisma.prediction.findMany({
      where: { matchId }
    });

    const pointsByBucket = new Map(
      scored.map((p) => [p.bucket, p.points])
    );

    assert.equal(pointsByBucket.get("ZERO_TO_FIVE"), 10);
    assert.equal(pointsByBucket.get("SIX_TO_TEN"), 3);
    assert.equal(pointsByBucket.get("ELEVEN_PLUS"), 0);

    assert.ok(scored.every((p) => p.scored === true));

    // Change ball totals to simulate a different result.
    // Already-scored predictions must not be overwritten.
    await prisma.ball.updateMany({
      where: { matchId, overNumber: 1 },
      data: { totalRuns: 0 }
    });

    // Second scoring attempt.
    await scoreCompletedOver(matchId, innings.id, 1);

    const scoredAgain = await prisma.prediction.findMany({
      where: { matchId }
    });

    const pointsAfterRetry = new Map(
      scoredAgain.map((p) => [p.bucket, p.points])
    );

    assert.equal(pointsAfterRetry.get("ZERO_TO_FIVE"), 10);
    assert.equal(pointsAfterRetry.get("SIX_TO_TEN"), 3);
    assert.equal(pointsAfterRetry.get("ELEVEN_PLUS"), 0);

    console.log("PASS: partial-over scoring and idempotency verified");
  } finally {
    // Clean up only this test's records.
    await prisma.prediction.deleteMany({
      where: { matchId }
    });

    await prisma.ball.deleteMany({
      where: { matchId }
    });

    await prisma.innings.deleteMany({
      where: { matchId }
    });

    if (match) {
      await prisma.match.deleteMany({
        where: { id: matchId }
      });
    }

    if (users.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: users.map((u) => u.id) } }
      });
    }
  }
});
