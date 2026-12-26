
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";

test("PostgreSQL + Express: prediction API validates authentication, locking and duplicates", async () => {
  const suffix = randomUUID();
  const matchId = `prediction-api-test-${suffix}`;
  const email = `prediction-api-${suffix}@example.test`;

  let user;
  let match;
  let server;

  try {
    user = await prisma.user.create({
      data: {
        email,
        name: "Prediction API Test",
        passwordHash: "not-a-real-password-hash",
        role: "FAN"
      }
    });

    match = await prisma.match.create({
      data: {
        id: matchId,
        teamA: "Test A",
        teamB: "Test B",
        status: "LIVE",
        lastSeq: 0
      }
    });

    const innings = await prisma.innings.create({
      data: {
        matchId,
        inningsNumber: 1,
        battingTeam: "Test A",
        bowlingTeam: "Test B",
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        status: "LIVE"
      }
    });

    const token = signToken(user);

    const app = createApp();
    server = createServer(app);

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    const endpoint =
      `http://127.0.0.1:${address.port}/api/matches/${matchId}/predictions`;
    const matchEndpoint = `http://127.0.0.1:${address.port}/api/matches/${matchId}`;

    async function submit(body, authToken = token) {
      return fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(body)
      });
    }

    async function matchDetails() {
      const response = await fetch(matchEndpoint, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(response.status, 200);
      return response.json();
    }

    async function setInningsState(legalBalls, startedOvers, extraTypes = {}) {
      await prisma.ball.deleteMany({ where: { inningsId: innings.id } });
      await prisma.innings.update({
        where: { id: innings.id },
        data: { legalBalls }
      });

      if (startedOvers.length) {
        await prisma.ball.createMany({
          data: startedOvers.map((overNumber, index) => {
            const extraType = extraTypes[overNumber] || null;
            return {
              matchId,
              inningsId: innings.id,
              seq: index + 1,
              overNumber,
              deliveryNumber: 1,
              legalBall: extraType === null,
              batter: "Test Batter",
              bowler: "Test Bowler",
              batterRuns: 0,
              extras: extraType ? 1 : 0,
              totalRuns: extraType ? 1 : 0,
              extraType
            };
          })
        });
      }
    }

    // 1. Missing authentication -> 401.
    const unauthenticated = await submit(
      { innings: 1, over: 1, bucket: "0-5" },
      null
    );
    assert.equal(unauthenticated.status, 401);

    // 2. Before any delivery, over 1 is the open target.
    const initialDetails = await matchDetails();
    assert.equal(initialDetails.prediction.open, true);
    assert.equal(initialDetails.prediction.over, 1);

    const valid = await submit({
      innings: 1,
      over: 1,
      bucket: "0-5"
    });
    assert.equal(valid.status, 201);

    const validBody = await valid.json();
    assert.ok(validBody.prediction?.id);

    // 3. Duplicate prediction -> 409.
    const duplicate = await submit({
      innings: 1,
      over: 1,
      bucket: "6-10"
    });
    assert.equal(duplicate.status, 409);

    // 4. A far-future over is not accepted.
    const farFuture = await submit({
      innings: 1,
      over: 20,
      bucket: "0-5"
    });
    assert.equal(farFuture.status, 400);

    // 5. Exercise target derivation and validation through both endpoints.
    const targetCases = [
      { legalBalls: 0, startedOvers: [1], extraTypes: { 1: "WIDE" }, expected: 2 },
      { legalBalls: 0, startedOvers: [1], extraTypes: { 1: "NO_BALL" }, expected: 2 },
      { legalBalls: 1, startedOvers: [1], expected: 2 },
      { legalBalls: 5, startedOvers: [1], expected: 2 },
      { legalBalls: 6, startedOvers: [1], expected: 2 },
      { legalBalls: 6, startedOvers: [1, 2], extraTypes: { 2: "WIDE" }, expected: 3 },
      { legalBalls: 11, startedOvers: [1, 2], expected: 3 },
      { legalBalls: 12, startedOvers: [1, 2], expected: 3 }
    ];

    for (const { legalBalls, startedOvers, extraTypes, expected } of targetCases) {
      await setInningsState(legalBalls, startedOvers, extraTypes);
      const details = await matchDetails();
      assert.equal(details.prediction.open, true);
      assert.equal(details.prediction.over, expected);

      const accepted = await submit({
        innings: 1,
        over: expected,
        bucket: "0-5"
      });
      assert.equal(accepted.status, 201);

      await prisma.prediction.deleteMany({ where: { matchId } });

      const currentOver = Math.floor(legalBalls / 6) + 1;
      if (startedOvers.includes(currentOver)) {
        const startedOver = await submit({
          innings: 1,
          over: currentOver,
          bucket: "0-5"
        });
        assert.equal(startedOver.status, 400);
      }

      const futureOver = await submit({
        innings: 1,
        over: expected + 1,
        bucket: "0-5"
      });
      assert.equal(futureOver.status, 400);
    }

    // Over 20 is the last valid target; once it starts, no target remains.
    await setInningsState(114, []);
    const lastOverDetails = await matchDetails();
    assert.equal(lastOverDetails.prediction.open, true);
    assert.equal(lastOverDetails.prediction.over, 20);
    const lastOverPrediction = await submit({
      innings: 1,
      over: 20,
      bucket: "0-5"
    });
    assert.equal(lastOverPrediction.status, 201);

    await setInningsState(114, [20]);
    const completedTargets = await matchDetails();
    assert.equal(completedTargets.prediction.open, false);
    assert.equal(completedTargets.prediction.over, null);
    for (const over of [20, 21]) {
      const rejected = await submit({ innings: 1, over, bucket: "0-5" });
      assert.equal(rejected.status, 400);
    }

    // Concurrent submissions by one fan: the unique constraint resolves the race.
    await setInningsState(6, [1]);
    const simultaneous = await Promise.all([
      submit({ innings: 1, over: 2, bucket: "0-5" }),
      submit({ innings: 1, over: 2, bucket: "6-10" })
    ]);
    assert.deepEqual(
      simultaneous.map((response) => response.status).sort(),
      [201, 409]
    );

    // 6. Invalid bucket -> 400.
    const invalidBucket = await submit({
      innings: 1,
      over: 3,
      bucket: "100+"
    });
    assert.equal(invalidBucket.status, 400);

    // 7. Invalid innings number -> 400.
    const invalidInnings = await submit({
      innings: 99,
      over: 2,
      bucket: "0-5"
    });
    assert.equal(invalidInnings.status, 400);

    // 8. Invalid over number -> 400.
    const invalidOver = await submit({
      innings: 1,
      over: 0,
      bucket: "0-5"
    });
    assert.equal(invalidOver.status, 400);

    // 9. Completed innings -> 400.
    await prisma.innings.update({
      where: { id: innings.id },
      data: { status: "COMPLETED" }
    });

    const completed = await submit({
      innings: 1,
      over: 3,
      bucket: "0-5"
    });
    assert.equal(completed.status, 400);

    console.log("PASS: prediction API authentication and validation verified");
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    // Delete only records created by this test.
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

    if (user) {
      await prisma.user.deleteMany({
        where: { id: user.id }
      });
    }
  }
});
