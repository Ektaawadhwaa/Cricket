import { test } from "node:test";
import assert from "node:assert/strict";
import { getPredictionTargetOver } from "../src/lib/predictionTarget.js";

test("prediction target is the first unstarted over, capped at the innings limit", () => {
  const cases = [
    { legalBalls: 0, started: false, expected: 1 },
    { legalBalls: 0, started: true, expected: 2 },
    { legalBalls: 1, started: true, expected: 2 },
    { legalBalls: 5, started: true, expected: 2 },
    { legalBalls: 6, started: false, expected: 2 },
    { legalBalls: 6, started: true, expected: 3 },
    { legalBalls: 11, started: true, expected: 3 },
    { legalBalls: 12, started: false, expected: 3 },
    { legalBalls: 114, started: false, expected: 20 },
    { legalBalls: 114, started: true, expected: null }
  ];

  for (const { legalBalls, started, expected } of cases) {
    assert.equal(
      getPredictionTargetOver(legalBalls, started),
      expected,
      `legalBalls=${legalBalls}, current over started=${started}`
    );
  }
});
