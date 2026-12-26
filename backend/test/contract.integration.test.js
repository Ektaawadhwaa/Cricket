import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

test("Contract tests: health, signup, login, matches, balls?since, and simulate (401/403/200)", async (t) => {
  const suffix = randomUUID();
  const matchId = `contract-test-${suffix}`;
  const fanEmail = `contract-fan-${suffix}@example.test`;
  const adminEmail = `contract-admin-${suffix}@example.test`;
  const password = "StrongPassword123!";

  let server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { email: { in: [fanEmail, adminEmail] } } });
    await prisma.$disconnect();
  });

  await prisma.match.create({
    data: { id: matchId, teamA: "India", teamB: "Australia", status: "LIVE", lastSeq: 0 }
  });
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.create({
    data: { email: adminEmail, name: "Contract Admin", passwordHash, role: "ADMIN" }
  });

  const app = createApp();
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  // 1. GET /api/health
  const healthRes = await fetch(`${base}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { status: "ok" });

  // 2. POST /api/auth/signup (role: "ADMIN" must be ignored -> "FAN")
  const signupRes = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: fanEmail, password, name: "Contract Fan", role: "ADMIN" })
  });
  assert.equal(signupRes.status, 201);
  const signupBody = await signupRes.json();
  assert.ok(typeof signupBody.token === "string" && signupBody.token.length > 0);
  assert.equal(signupBody.user.email, fanEmail);
  assert.equal(signupBody.user.role, "FAN");
  assert.equal(signupBody.user.passwordHash, undefined);

  // Duplicate signup -> 409
  const dupRes = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: fanEmail, password, name: "Contract Fan" })
  });
  assert.equal(dupRes.status, 409);

  // 3. POST /api/auth/login (wrong password -> 401, valid -> 200)
  const badLogin = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password: "wrong-password" })
  });
  assert.equal(badLogin.status, 401);

  const adminLogin = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password })
  });
  assert.equal(adminLogin.status, 200);
  const adminBody = await adminLogin.json();
  assert.ok(typeof adminBody.token === "string");
  assert.equal(adminBody.user.role, "ADMIN");

  // 4. GET /api/matches
  const matchesRes = await fetch(`${base}/api/matches`);
  assert.equal(matchesRes.status, 200);
  const matchesBody = await matchesRes.json();
  assert.ok(Array.isArray(matchesBody.matches));
  assert.ok(matchesBody.matches.some((m) => m.id === matchId));

  // 5. POST /api/matches/:id/simulate (401 unauth, 403 fan, 200 admin)
  const simUnauth = await fetch(`${base}/api/matches/${matchId}/simulate`, { method: "POST" });
  assert.equal(simUnauth.status, 401);

  const simFan = await fetch(`${base}/api/matches/${matchId}/simulate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${signupBody.token}` }
  });
  assert.equal(simFan.status, 403);

  const simAdmin1 = await fetch(`${base}/api/matches/${matchId}/simulate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminBody.token}` }
  });
  assert.equal(simAdmin1.status, 200);
  const simBody1 = await simAdmin1.json();
  assert.equal(simBody1.ok, true);
  assert.equal(simBody1.ball.type, "ball");
  assert.equal(simBody1.ball.seq, 1);

  const simAdmin2 = await fetch(`${base}/api/matches/${matchId}/simulate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminBody.token}` }
  });
  assert.equal(simAdmin2.status, 200);
  const simBody2 = await simAdmin2.json();
  assert.equal(simBody2.ball.seq, 2);

  // 6. GET /api/matches/:id/balls?since=<seq>
  const ballsRes = await fetch(`${base}/api/matches/${matchId}/balls?since=1`);
  assert.equal(ballsRes.status, 200);
  const ballsBody = await ballsRes.json();
  assert.ok(Array.isArray(ballsBody.balls));
  assert.equal(ballsBody.balls.length, 1);
  assert.equal(ballsBody.balls[0].seq, 2);
});
