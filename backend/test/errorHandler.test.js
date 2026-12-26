import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { AppError } from "../src/errors/AppError.js";
import { errorHandler } from "../src/middleware/errorHandler.js";

test("errorHandler: preserves operational 503/400 messages and hides unexpected 500 details", async (t) => {
  const app = express();

  app.get("/op-503", (_req, _res, next) => {
    next(new AppError("I'm unable to understand your question right now. Please try again shortly.", 503, "quota_exceeded"));
  });
  app.get("/op-400", (_req, _res, next) => {
    next(new AppError("Question is required", 400, "VALIDATION_ERROR"));
  });
  app.get("/boom-500", (_req, _res, next) => {
    next(new Error("SECRET_DB_PASSWORD_LEAK"));
  });
  app.use(errorHandler);

  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;

  const r503 = await fetch(`${base}/op-503`);
  assert.equal(r503.status, 503);
  assert.deepEqual(await r503.json(), {
    message: "I'm unable to understand your question right now. Please try again shortly."
  });

  const r400 = await fetch(`${base}/op-400`);
  assert.equal(r400.status, 400);
  assert.deepEqual(await r400.json(), { message: "Question is required" });

  const r500 = await fetch(`${base}/boom-500`);
  assert.equal(r500.status, 500);
  assert.deepEqual(await r500.json(), { message: "Internal server error" });
});
