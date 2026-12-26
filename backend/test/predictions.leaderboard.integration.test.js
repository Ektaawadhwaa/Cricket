
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

test("PostgreSQL + Express: leaderboard returns competition ranks for tied users", async () => {
  const suffix = randomUUID();
  const matchId = `leaderboard-test-${suffix}`;
  const users = [];
  let server;
  let match;

  try {
    // Create four temporary FAN users.
    for (let i = 0; i < 4; i++) {
      users.push(await prisma.user.create({
        data: {
          email: `leaderboard-${i}-${suffix}@example.test`,
          name: `Leaderboard User ${i + 1}`,
          passwordHash: "not-a-real-password-hash",
          role: "FAN"
        }
      }));
    }

    // Create a unique test match.
    match = await prisma.match.create({
      data: {
        id: matchId,
        teamA: "Test A",
        teamB: "Test B",
        status: "LIVE",
        lastSeq: 0
      }
    });

    // Points: 100, 100, 80, 70.
    const points = [100, 100, 80, 70];

    for (let i = 0; i < users.length; i++) {
      await prisma.prediction.create({
        data: {
          userId: users[i].id,
          matchId,
          innings: 1,
          over: 1,
          bucket: "ZERO_TO_FIVE",
          points: points[i],
          scored: true
        }
      });
    }

    // Start the actual Express app on an ephemeral local port.
    const app = createApp();
    server = createServer(app);

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    const url = `http://127.0.0.1:${address.port}/api/matches/${matchId}/leaderboard`;

    // Call the real HTTP endpoint.
    const response = await fetch(url);
    assert.equal(response.status, 200);

    const body = await response.json();
    assert.ok(Array.isArray(body.entries));

    assert.equal(body.entries.length, 4);

    // Verify points and competition ranks.
    const expected = [
      { name: "Leaderboard User 1", points: 100, rank: 1 },
      { name: "Leaderboard User 2", points: 100, rank: 1 },
      { name: "Leaderboard User 3", points: 80, rank: 3 },
      { name: "Leaderboard User 4", points: 70, rank: 4 }
    ];

    const actual = body.entries.map((entry) => ({
      name: entry.name,
      points: entry.points,
      rank: entry.rank
    }));

    assert.deepEqual(actual, expected);

    console.log("PASS: leaderboard endpoint returns ranks 1, 1, 3, 4");
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    // Delete only this test's records.
    await prisma.prediction.deleteMany({
      where: { matchId }
    });

    if (match) {
      await prisma.match.deleteMany({
        where: { id: matchId }
      });
    }

    if (users.length) {
      await prisma.user.deleteMany({
        where: { id: { in: users.map((user) => user.id) } }
      });
    }
  }
});
