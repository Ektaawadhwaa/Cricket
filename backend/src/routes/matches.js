import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { buildInningsScorecard, formatBallEvent, formatOvers, formatScore } from "../lib/cricket.js";
import { getPredictionTargetOver } from "../lib/predictionTarget.js";
import { optionalAuth, requireAuth, requireAdmin } from "../middleware/auth.js";
import { generateNextBall } from "../simulator/demoSimulator.js";

const router = Router();

const BUCKET_TO_DISPLAY = {
  ZERO_TO_FIVE: "0-5",
  SIX_TO_TEN: "6-10",
  ELEVEN_PLUS: "11+"
};

router.get("/", async (_req, res, next) => {
  try {
    const matches = await prisma.match.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, teamA: true, teamB: true, status: true, lastSeq: true }
    });
    return res.json({ matches });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id", optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const activeInnings = await prisma.innings.findFirst({
      where: { matchId: id, status: "LIVE" },
      orderBy: { inningsNumber: "desc" }
    });

    const recentBallRows = await prisma.ball.findMany({
      where: { matchId: id },
      orderBy: { seq: "desc" },
      take: 40
    });
    const recentBalls = recentBallRows.map((b) => formatBallEvent(b));

    const recentChat = await prisma.chatMessage.findMany({
      where: { matchId: id },
      orderBy: { createdAt: "desc" },
      take: 50
    });

    const currentInningsNumber = activeInnings?.inningsNumber || 1;
    const currentOver = activeInnings ? Math.floor(activeInnings.legalBalls / 6) + 1 : 1;
    const currentOverDelivery = activeInnings
      ? await prisma.ball.findFirst({
          where: { inningsId: activeInnings.id, overNumber: currentOver },
          select: { id: true }
        })
      : null;
    const targetOver = activeInnings
      ? getPredictionTargetOver(activeInnings.legalBalls, Boolean(currentOverDelivery))
      : null;
    let myBucket = "";
    let myResult = null;

    if (req.user && activeInnings && targetOver !== null) {
      const existingPred = await prisma.prediction.findUnique({
        where: {
          userId_matchId_innings_over: {
            userId: req.user.id,
            matchId: id,
            innings: currentInningsNumber,
            over: targetOver
          }
        }
      });
      myBucket = existingPred ? (BUCKET_TO_DISPLAY[existingPred.bucket] || existingPred.bucket) : "";
    }

    if (req.user) {
      const result = await prisma.prediction.findFirst({
        where: { userId: req.user.id, matchId: id, scored: true },
        orderBy: [{ innings: "desc" }, { over: "desc" }],
        select: { innings: true, over: true, bucket: true, points: true }
      });
      if (result) {
        const resultInnings = await prisma.innings.findUnique({
          where: { matchId_inningsNumber: { matchId: id, inningsNumber: result.innings } },
          select: { id: true }
        });
        let actualRuns = null;
        if (resultInnings) {
          const sumResult = await prisma.ball.aggregate({
            where: { inningsId: resultInnings.id, overNumber: result.over },
            _sum: { totalRuns: true }
          });
          actualRuns = sumResult._sum.totalRuns ?? 0;
        }
        myResult = {
          innings: result.innings,
          over: result.over,
          bucket: BUCKET_TO_DISPLAY[result.bucket] || result.bucket,
          actualRuns,
          points: result.points ?? 0
        };
      }
    }

    const latestSummaryInnings = await prisma.innings.findFirst({
      where: { matchId: id, summary: { not: null } },
      orderBy: { inningsNumber: "desc" },
      select: { inningsNumber: true, battingTeam: true, summary: true }
    });

    return res.json({
      match: {
        id: match.id,
        teamA: match.teamA,
        teamB: match.teamB,
        status: match.status
      },
      score: formatScore(activeInnings),
      lastSeq: match.lastSeq,
      recentBalls,
      recentChat: recentChat.reverse(),
      lastSummary: latestSummaryInnings || null,
      prediction: {
        open: targetOver !== null,
        innings: currentInningsNumber,
        over: targetOver,
        myBucket,
        result: myResult
      }
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/balls", async (req, res, next) => {
  try {
    const { id } = req.params;
    const since = Number(req.query.since || "0");
    const safeSince = Number.isFinite(since) && since >= 0 ? since : 0;

    const ballRows = await prisma.ball.findMany({
      where: { matchId: id, seq: { gt: safeSince } },
      orderBy: { seq: "asc" }
    });

    return res.json({ balls: ballRows.map((b) => formatBallEvent(b)) });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/scorecard", async (req, res, next) => {
  try {
    const { id } = req.params;
    const match = await prisma.match.findUnique({
      where: { id },
      select: { id: true }
    });
    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const activeInnings = await prisma.innings.findFirst({
      where: { matchId: id, status: "LIVE" },
      orderBy: { inningsNumber: "desc" }
    });
    const innings = activeInnings || await prisma.innings.findFirst({
      where: { matchId: id },
      orderBy: { inningsNumber: "desc" }
    });
    const balls = innings
      ? await prisma.ball.findMany({
          where: { inningsId: innings.id },
          orderBy: { seq: "asc" }
        })
      : [];
    const scorecard = buildInningsScorecard(balls, {
      striker: innings?.striker,
      nonStriker: innings?.nonStriker
    });

    return res.json({
      ...scorecard,
      innings: innings ? {
        number: innings.inningsNumber,
        battingTeam: innings.battingTeam,
        bowlingTeam: innings.bowlingTeam,
        runs: scorecard.runs,
        wickets: scorecard.wickets,
        overs: formatOvers(scorecard.legalBalls)
      } : null
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/:id/simulate", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const event = await generateNextBall(id);
    if (!event) {
      return res.status(404).json({ message: "Match not found" });
    }
    return res.json({ ok: true, ball: event });
  } catch (err) {
    return next(err);
  }
});

export default router;
