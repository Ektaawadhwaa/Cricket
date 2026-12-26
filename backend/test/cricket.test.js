import test from "node:test";
import assert from "node:assert/strict";
import {
  formatOvers,
  calcRunRate,
  formatBallEvent,
  formatScore,
  getBattingOrder,
  nextBattingState,
  nextDeliveryOutcome
} from "../src/lib/cricket.js";

test("cricket.js: overs formatting, run rate, and bye outcome", () => {
  assert.equal(formatOvers(0), "0.0");
  assert.equal(formatOvers(7), "1.1");
  assert.equal(formatOvers(12), "2.0");
  assert.equal(calcRunRate(36, 24), "9.00");

  // Deterministic bye outcome via injected RNG (0.14 <= roll < 0.17)
  const outcome = nextDeliveryOutcome({ battingTeam: "India", wickets: 0, legalBalls: 0 }, () => 0.15);
  assert.equal(outcome.isBye, true);
  assert.equal(outcome.legalBall, true);
  assert.equal(outcome.batterRuns, 0);
  assert.equal(outcome.extras, 1);
  assert.equal(outcome.runs, 1);

  const formatted = formatBallEvent({
    seq: 10,
    overNumber: 2,
    deliveryNumber: 4,
    legalBall: true,
    extraType: "BYE",
    totalRuns: 1,
    batterRuns: 0,
    extras: 1,
    wicket: false,
    wicketType: null,
    batter: "Virat Kohli",
    bowler: "Pat Cummins",
    commentary: "1 bye"
  });
  assert.equal(formatted.isBye, true);
  assert.equal(formatted.extraType, "BYE");
  assert.equal(formatted.runs, 1);
  assert.deepEqual(formatScore({
    battingTeam: "Australia",
    bowlingTeam: "India",
    runs: 12,
    wickets: 1,
    legalBalls: 7
  }), {
    runs: 12,
    wickets: 1,
    overs: "1.1",
    runRate: "10.29",
    battingTeam: "Australia",
    bowlingTeam: "India"
  });
});

test("batting state rotates strike and advances without reusing a dismissed batter", () => {
  const order = getBattingOrder("India");
  const innings = {
    battingTeam: "India",
    wickets: 0,
    striker: order[0],
    nonStriker: order[1]
  };
  const single = {
    legalBall: true,
    batterRuns: 1,
    extras: 0,
    isWide: false,
    isNoBall: false,
    isBye: false,
    isLegBye: false,
    wicket: false
  };

  const afterSingle = nextBattingState(innings, single, 1);
  assert.deepEqual(afterSingle, {
    striker: order[1],
    nonStriker: order[0]
  });
  assert.equal(nextDeliveryOutcome({ ...innings, ...afterSingle }, () => 0.3).batter, order[1]);

  const dismissal = { ...single, batterRuns: 0, wicket: true };
  const afterDismissal = nextBattingState(
    { ...innings, ...afterSingle },
    dismissal,
    2
  );
  assert.deepEqual(afterDismissal, {
    striker: order[2],
    nonStriker: order[0]
  });
  assert.equal(
    nextDeliveryOutcome({
      ...innings,
      ...afterDismissal,
      wickets: 1
    }, () => 0.3).batter,
    order[2]
  );

  const overEnd = nextBattingState(innings, { ...single, batterRuns: 0 }, 6);
  assert.deepEqual(overEnd, {
    striker: order[1],
    nonStriker: order[0]
  });
  const singleAtOverEnd = nextBattingState(innings, single, 6);
  assert.deepEqual(singleAtOverEnd, {
    striker: order[0],
    nonStriker: order[1]
  });
});
