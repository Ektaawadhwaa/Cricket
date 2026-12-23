import { prisma } from "../lib/prisma.js";
import {
  MAX_LEGAL_BALLS,
  MAX_WICKETS,
  formatBallEvent,
  formatScore,
  nextDeliveryOutcome,
  templateCommentary
} from "../lib/cricket.js";
import { broadcastToMatch } from "../ws/hub.js";
import { queueCommentaryBatch } from "../lib/ai.js";

let demoInterval = null;
let isTicking = false;
const matchQueues = new Map();

function getExtraType(outcome) {
  if (outcome.isWide) return "WIDE";
  if (outcome.isNoBall) return "NO_BALL";
  if (outcome.isBye) return "BYE";
  if (outcome.isLegBye) return "LEG_BYE";
  return null;
}

export async function ensureDemoMatch() {
  return prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      teamA: "India",
      teamB: "Australia",
      status: "LIVE",
      lastSeq: 0
    }
  });
}

async function ensureActiveInnings(tx, match) {
  let innings = await tx.innings.findFirst({
    where: { matchId: match.id, status: "LIVE" },
    orderBy: { inningsNumber: "desc" }
  });

  if (!innings) {
    const lastInnings = await tx.innings.findFirst({
      where: { matchId: match.id },
      orderBy: { inningsNumber: "desc" }
    });
    const nextNumber = (lastInnings?.inningsNumber || 0) + 1;
    const isFirstOfPair = nextNumber % 2 === 1;

    innings = await tx.innings.create({
      data: {
        matchId: match.id,
        inningsNumber: nextNumber,
        battingTeam: isFirstOfPair ? match.teamA : match.teamB,
        bowlingTeam: isFirstOfPair ? match.teamB : match.teamA,
        status: "LIVE"
      }
    });
  }

  return innings;
}

export function generateNextBall(matchId) {
  const prev = matchQueues.get(matchId) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => executeNextBall(matchId));
  matchQueues.set(matchId, next);
  next.finally(() => {
    if (matchQueues.get(matchId) === next) {
      matchQueues.delete(matchId);
    }
  }).catch(() => {});
  return next;
}

async function executeNextBall(matchId) {
  const result = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) return null;
    if (matchId !== "demo" && match.status === "COMPLETED") return null;

    const innings = await ensureActiveInnings(tx, match);
    const outcome = nextDeliveryOutcome(innings);

    const newLegalBalls = innings.legalBalls + (outcome.legalBall ? 1 : 0);
    const newRuns = innings.runs + outcome.runs;
    const newWickets = innings.wickets + (outcome.wicket ? 1 : 0);

    const overNumber = Math.floor(innings.legalBalls / 6) + 1;
    const deliveryNumber = (innings.legalBalls % 6) + 1;

    const updatedMatch = await tx.match.update({
      where: { id: matchId },
      data: { lastSeq: { increment: 1 }, status: "LIVE" }
    });

    const ballData = {
      matchId,
      inningsId: innings.id,
      seq: updatedMatch.lastSeq,
      overNumber,
      deliveryNumber,
      legalBall: outcome.legalBall,
      batter: outcome.batter,
      bowler: outcome.bowler,
      batterRuns: outcome.batterRuns,
      extras: outcome.extras,
      totalRuns: outcome.runs,
      extraType: getExtraType(outcome),
      wicket: outcome.wicket,
      wicketType: outcome.wicketType,
      dismissedPlayer: outcome.wicket ? outcome.batter : null,
      commentary: null
    };
    ballData.commentary = templateCommentary(ballData);

    const createdBall = await tx.ball.create({ data: ballData });

    const isSecondOfPair = innings.inningsNumber % 2 === 0;
    let targetRuns = null;
    if (isSecondOfPair) {
      const firstInnings = await tx.innings.findUnique({
        where: {
          matchId_inningsNumber: {
            matchId,
            inningsNumber: innings.inningsNumber - 1
          }
        }
      });
      if (firstInnings) targetRuns = firstInnings.runs + 1;
    }

    const inningsEnded =
      newWickets >= MAX_WICKETS ||
      newLegalBalls >= MAX_LEGAL_BALLS ||
      (isSecondOfPair && targetRuns !== null && newRuns >= targetRuns);

    const updatedInnings = await tx.innings.update({
      where: { id: innings.id },
      data: {
        runs: newRuns,
        wickets: newWickets,
        legalBalls: newLegalBalls,
        status: inningsEnded ? "COMPLETED" : "LIVE"
      }
    });

    if (inningsEnded && !isSecondOfPair) {
      await tx.innings.create({
        data: {
          matchId,
          inningsNumber: innings.inningsNumber + 1,
          battingTeam: match.teamB,
          bowlingTeam: match.teamA,
          status: "LIVE"
        }
      });
    } else if (inningsEnded && isSecondOfPair && matchId !== "demo") {
      await tx.match.update({
        where: { id: matchId },
        data: { status: "COMPLETED" }
      });
    }

    return {
      ball: createdBall,
      score: formatScore(updatedInnings),
      inningsEnded
    };
  });

  if (!result) return null;

  const event = formatBallEvent(result.ball, result.score);
  broadcastToMatch(matchId, event);
  queueCommentaryBatch(matchId, result.ball);

  if ((result.ball.legalBall && result.ball.deliveryNumber === 6) || result.inningsEnded) {
    await scoreCompletedOver(matchId, result.ball.inningsId, result.ball.overNumber);
  }
  return event;
}

const BUCKET_INDEX = {
  ZERO_TO_FIVE: 0,
  SIX_TO_TEN: 1,
  ELEVEN_PLUS: 2
};

export async function scoreCompletedOver(matchId, inningsId, overNumber) {
  try {
    const innings = await prisma.innings.findUnique({ where: { id: inningsId } });
    if (!innings) return;

    const overBalls = await prisma.ball.findMany({
      where: { inningsId, overNumber },
      select: { totalRuns: true }
    });
    const totalRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
    const actualIdx = totalRuns <= 5 ? 0 : totalRuns <= 10 ? 1 : 2;

    const predictions = await prisma.prediction.findMany({
      where: { matchId, innings: innings.inningsNumber, over: overNumber, scored: false }
    });

    for (const pred of predictions) {
      const diff = Math.abs(BUCKET_INDEX[pred.bucket] - actualIdx);
      const points = diff === 0 ? 10 : diff === 1 ? 3 : 0;
      await prisma.prediction.updateMany({
        where: { id: pred.id, scored: false },
        data: { points, scored: true }
      });
    }
  } catch (err) {
    console.error("[predictions] Scoring error:", err.message);
  }
}

export async function startDemoSimulator() {
  if (demoInterval) return;

  await ensureDemoMatch();
  console.log("[simulator] Starting always-live demo simulator (1 ball every 2s)");
  demoInterval = setInterval(async () => {
    if (isTicking) return;
    isTicking = true;
    try {
      await generateNextBall("demo");
    } catch (err) {
      console.error("[simulator] Tick failed:", err.message);
    } finally {
      isTicking = false;
    }
  }, 2000);
}
