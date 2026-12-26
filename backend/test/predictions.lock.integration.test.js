
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma.js";
import { getPredictionTargetOver } from "../src/lib/predictionTarget.js";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function createFixture() {
  const suffix = randomUUID();

  const user = await prisma.user.create({
    data: {
      email: `prediction-lock-${suffix}@example.test`,
      name: "Prediction Integration Test",
      passwordHash: "not-a-real-password-hash",
      role: "FAN"
    }
  });

  const match = await prisma.match.create({
    data: {
      id: `prediction-lock-test-${suffix}`,
      teamA: "Test A",
      teamB: "Test B",
      status: "LIVE",
      lastSeq: 0
    }
  });

  const innings = await prisma.innings.create({
    data: {
      matchId: match.id,
      inningsNumber: 1,
      battingTeam: "Test A",
      bowlingTeam: "Test B",
      runs: 0,
      wickets: 0,
      legalBalls: 5,
      status: "LIVE"
    }
  });

  await prisma.ball.create({
    data: {
      matchId: match.id,
      inningsId: innings.id,
      seq: 1,
      overNumber: 1,
      deliveryNumber: 1,
      legalBall: true,
      batter: "Test Batter",
      bowler: "Test Bowler",
      batterRuns: 0,
      extras: 0,
      totalRuns: 0
    }
  });

  return { user, match, innings };
}

async function cleanupFixture(fixture) {
  if (!fixture) return;

  await prisma.prediction.deleteMany({
    where: { matchId: fixture.match.id }
  });
  await prisma.ball.deleteMany({
    where: { matchId: fixture.match.id }
  });
  await prisma.innings.deleteMany({
    where: { matchId: fixture.match.id }
  });
  await prisma.match.deleteMany({
    where: { id: fixture.match.id }
  });
  await prisma.user.deleteMany({
    where: { id: fixture.user.id }
  });
}

async function lockInnings(tx, matchId) {
  const rows = await tx.$queryRaw`
    SELECT id, "legalBalls", status
    FROM "Innings"
    WHERE "matchId" = ${matchId}
      AND "inningsNumber" = 1
    FOR UPDATE
  `;
  return rows[0] ?? null;
}

async function isPredictionOpen(tx, innings, requestedOver) {
  if (!innings || innings.status !== "LIVE") return false;

  const legalBalls = Number(innings.legalBalls);
  const currentOver = Math.floor(legalBalls / 6) + 1;
  const currentOverDelivery = await tx.ball.findFirst({
    where: { inningsId: innings.id, overNumber: currentOver },
    select: { id: true }
  });

  return requestedOver === getPredictionTargetOver(
    legalBalls,
    Boolean(currentOverDelivery)
  );
}

// Test 1: Simulator locks first.
// Prediction must wait, see the first delivery in over 2,
// and reject a prediction for over 2.
test("simulator locks first: late prediction is rejected", async () => {
  let fixture;
  let releaseSimulator;

  try {
    fixture = await createFixture();

    let signalSimulatorLocked;
    const simulatorLocked = new Promise((resolve) => {
      signalSimulatorLocked = resolve;
    });

    const holdSimulator = new Promise((resolve) => {
      releaseSimulator = resolve;
    });

    const simulatorTx = prisma.$transaction(async (tx) => {
      const innings = await lockInnings(tx, fixture.match.id);
      assert.ok(innings);

      signalSimulatorLocked();
      await holdSimulator;

      await tx.innings.update({
        where: { id: innings.id },
        data: { legalBalls: 6 }
      });
      await tx.ball.create({
        data: {
          matchId: fixture.match.id,
          inningsId: innings.id,
          seq: 2,
          overNumber: 2,
          deliveryNumber: 1,
          legalBall: false,
          batter: "Test Batter",
          bowler: "Test Bowler",
          batterRuns: 0,
          extras: 1,
          totalRuns: 1,
          extraType: "WIDE"
        }
      });
    }, { maxWait: 5000, timeout: 15000 });

    await simulatorLocked;

    let signalPredictionStarted;
    const predictionStarted = new Promise((resolve) => {
      signalPredictionStarted = resolve;
    });

    const predictionTx = prisma.$transaction(async (tx) => {
      signalPredictionStarted();

      const innings = await lockInnings(tx, fixture.match.id);
      const accepted = await isPredictionOpen(tx, innings, 2);

      if (!accepted) {
        return {
          accepted,
          legalBalls: Number(innings.legalBalls)
        };
      }

      await tx.prediction.create({
        data: {
          userId: fixture.user.id,
          matchId: fixture.match.id,
          innings: 1,
          over: 2,
          bucket: "ZERO_TO_FIVE"
        }
      });

      return {
        accepted,
        legalBalls: Number(innings.legalBalls)
      };
    }, { maxWait: 5000, timeout: 15000 });

    await predictionStarted;
    await delay(150);
    releaseSimulator();

    await simulatorTx;
    const result = await predictionTx;

    assert.equal(result.accepted, false);
    assert.equal(result.legalBalls, 6);

    const saved = await prisma.prediction.findFirst({
      where: {
        matchId: fixture.match.id,
        userId: fixture.user.id,
        innings: 1,
        over: 2
      }
    });

    assert.equal(saved, null);
  } finally {
    if (releaseSimulator) releaseSimulator();
    if (fixture) await cleanupFixture(fixture);
  }
});

// Test 2: Prediction locks first.
// Simulator must wait until the prediction commits.
test("prediction locks first: prediction commits before simulator advances", async () => {
  let fixture;
  let releasePrediction;

  try {
    fixture = await createFixture();

    let signalPredictionLocked;
    const predictionLocked = new Promise((resolve) => {
      signalPredictionLocked = resolve;
    });

    const holdPrediction = new Promise((resolve) => {
      releasePrediction = resolve;
    });

    const predictionTx = prisma.$transaction(async (tx) => {
      const innings = await lockInnings(tx, fixture.match.id);
      assert.ok(innings);
      assert.equal(await isPredictionOpen(tx, innings, 2), true);

      const prediction = await tx.prediction.create({
        data: {
          userId: fixture.user.id,
          matchId: fixture.match.id,
          innings: 1,
          over: 2,
          bucket: "SIX_TO_TEN"
        }
      });

      signalPredictionLocked();
      await holdPrediction;
      return prediction;
    }, { maxWait: 5000, timeout: 15000 });

    await predictionLocked;

    let signalSimulatorStarted;
    const simulatorStarted = new Promise((resolve) => {
      signalSimulatorStarted = resolve;
    });

    const simulatorTx = prisma.$transaction(async (tx) => {
      signalSimulatorStarted();

      const rows = await tx.$queryRaw`
        SELECT id, "legalBalls"
        FROM "Innings"
        WHERE "matchId" = ${fixture.match.id}
          AND "inningsNumber" = 1
        FOR UPDATE
      `;

      assert.ok(rows[0]);

      const updated = await tx.innings.update({
        where: { id: rows[0].id },
        data: {
          legalBalls: Number(rows[0].legalBalls) + 1
        }
      });
      await tx.ball.create({
        data: {
          matchId: fixture.match.id,
          inningsId: rows[0].id,
          seq: 2,
          overNumber: 1,
          deliveryNumber: 2,
          legalBall: true,
          batter: "Test Batter",
          bowler: "Test Bowler",
          batterRuns: 0,
          extras: 0,
          totalRuns: 0
        }
      });
      return updated;
    }, { maxWait: 5000, timeout: 15000 });

    await simulatorStarted;
    await delay(150);
    releasePrediction();

    const [savedPrediction, updatedInnings] =
      await Promise.all([predictionTx, simulatorTx]);

    assert.ok(savedPrediction.id);
    assert.equal(updatedInnings.legalBalls, 6);

    const persisted = await prisma.prediction.findUnique({
      where: { id: savedPrediction.id }
    });

    assert.ok(persisted);
    assert.equal(persisted.over, 2);
  } finally {
    if (releasePrediction) releasePrediction();
    if (fixture) await cleanupFixture(fixture);
  }
});
