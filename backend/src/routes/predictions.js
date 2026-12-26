import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { getPredictionTargetOver } from "../lib/predictionTarget.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

const DISPLAY_TO_BUCKET = {
  "0-5": "ZERO_TO_FIVE",
  "6-10": "SIX_TO_TEN",
  "11+": "ELEVEN_PLUS"
};

router.post("/:id/predictions", requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { innings, over, bucket } = req.body || {};

    const mappedBucket = DISPLAY_TO_BUCKET[bucket];
    if (!mappedBucket) {
      return res.status(400).json({ message: "Bucket must be 0-5, 6-10, or 11+" });
    }

    const inningsNum = Number(innings);
    const overNum = Number(over);
    if (!Number.isInteger(inningsNum) || !Number.isInteger(overNum) || overNum < 1) {
      return res.status(400).json({ message: "Valid innings and over are required" });
    }

    const prediction = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw`
        SELECT id, "legalBalls", status
        FROM "Innings"
        WHERE "matchId" = ${id} AND "inningsNumber" = ${inningsNum}
        FOR UPDATE
      `;
      const activeInnings = rows[0];
      if (!activeInnings || activeInnings.status !== "LIVE") {
        const err = new Error("Innings is not currently live");
        err.status = 400;
        throw err;
      }

      const currentOver = Math.floor(Number(activeInnings.legalBalls) / 6) + 1;
      const currentOverDelivery = await tx.ball.findFirst({
        where: { inningsId: activeInnings.id, overNumber: currentOver },
        select: { id: true }
      });
      const targetOver = getPredictionTargetOver(
        Number(activeInnings.legalBalls),
        Boolean(currentOverDelivery)
      );

      if (overNum !== targetOver) {
        const err = new Error("Predictions are only open for the next unstarted over");
        err.status = 400;
        throw err;
      }

      return tx.prediction.create({
        data: {
          userId: req.user.id,
          matchId: id,
          innings: inningsNum,
          over: overNum,
          bucket: mappedBucket
        }
      });
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(409).json({ message: "You already submitted a prediction for this over" });
    }
    return next(err);
  }
});

router.get("/:id/leaderboard", async (req, res, next) => {
  try {
    const { id } = req.params;
    const grouped = await prisma.prediction.groupBy({
      by: ["userId"],
      where: { matchId: id, scored: true },
      _sum: { points: true }
    });

    if (!grouped.length) {
      return res.json({ entries: [] });
    }

    const users = await prisma.user.findMany({
      where: { id: { in: grouped.map((g) => g.userId) } },
      select: { id: true, name: true }
    });
    const nameMap = new Map(users.map((u) => [u.id, u.name]));

    const sorted = grouped
      .map((g) => ({
        userId: g.userId,
        name: nameMap.get(g.userId) || "Fan",
        points: g._sum.points || 0
      }))
      .sort((a, b) => b.points - a.points || a.userId.localeCompare(b.userId));

    let currentRank = 1;
    const entries = sorted.map((entry, idx) => {
      if (idx > 0 && entry.points < sorted[idx - 1].points) {
        currentRank = idx + 1;
      }
      return { rank: currentRank, ...entry };
    });

    return res.json({ entries });
  } catch (err) {
    return next(err);
  }
});

export default router;
