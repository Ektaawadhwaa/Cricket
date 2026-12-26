
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma.js";
import { generateNextBall } from "../src/simulator/demoSimulator.js";

async function createTestMatch(id) {
  return prisma.match.create({
    data: {
      id,
      teamA: "Test India",
      teamB: "Test Australia",
      status: "LIVE",
      lastSeq: 0
    }
  });
}

test("PostgreSQL integration: concurrent deliveries are serialized", async (t) => {
  const matchId = `concurrency-${randomUUID()}`;

  try {
    await createTestMatch(matchId);

    const innings = await prisma.innings.create({
      data: {
        matchId,
        inningsNumber: 1,
        battingTeam: "Test India",
        bowlingTeam: "Test Australia"
      }
    });

    const [first, second] = await Promise.all([
      generateNextBall(matchId),
      generateNextBall(matchId)
    ]);

    assert.ok(first);
    assert.ok(second);

    const balls = await prisma.ball.findMany({
      where: { matchId },
      orderBy: { seq: "asc" }
    });

    const updatedMatch = await prisma.match.findUnique({
      where: { id: matchId }
    });

    const updatedInnings = await prisma.innings.findUnique({
      where: { id: innings.id }
    });

    assert.equal(balls.length, 2);
    assert.deepEqual(balls.map(ball => ball.seq), [1, 2]);
    assert.equal(updatedMatch.lastSeq, 2);

    assert.equal(
      updatedInnings.runs,
      balls.reduce((sum, ball) => sum + ball.totalRuns, 0)
    );

    assert.equal(
      updatedInnings.legalBalls,
      balls.filter(ball => ball.legalBall).length
    );

    console.log("PASS: concurrent deliveries were serialized");
  } finally {
    await prisma.match.deleteMany({ where: { id: matchId } });
  }
});

test("PostgreSQL integration: completed match cannot create a third innings", async () => {
  const matchId = `completion-${randomUUID()}`;

  try {
    await createTestMatch(matchId);

    await prisma.innings.create({
      data: {
        matchId,
        inningsNumber: 1,
        battingTeam: "Test India",
        bowlingTeam: "Test Australia",
        runs: 100,
        wickets: 10,
        legalBalls: 120,
        status: "COMPLETED"
      }
    });

    const secondInnings = await prisma.innings.create({
      data: {
        matchId,
        inningsNumber: 2,
        battingTeam: "Test Australia",
        bowlingTeam: "Test India",
        runs: 0,
        wickets: 9,
        legalBalls: 120,
        status: "LIVE"
      }
    });

    const event = await generateNextBall(matchId);

    assert.ok(event);

    const completedMatch = await prisma.match.findUnique({
      where: { id: matchId }
    });

    const completedInnings = await prisma.innings.findUnique({
      where: { id: secondInnings.id }
    });

    assert.equal(completedMatch.status, "COMPLETED");
    assert.equal(completedInnings.status, "COMPLETED");

    const ballCountBefore = await prisma.ball.count({
      where: { matchId }
    });

    const nextEvent = await generateNextBall(matchId);

    assert.equal(nextEvent, null);

    const ballCountAfter = await prisma.ball.count({
      where: { matchId }
    });

    const inningsCount = await prisma.innings.count({
      where: { matchId }
    });

    assert.equal(ballCountAfter, ballCountBefore);
    assert.equal(inningsCount, 2);

    console.log("PASS: completed match cannot generate a third innings");
  } finally {
    await prisma.match.deleteMany({ where: { id: matchId } });
  }
});

test.after(async () => {
  await prisma.$disconnect();
});
