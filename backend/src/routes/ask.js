import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { answerMatchQuestion } from "../lib/ai.js";

const DEFAULT_ASK_MAX_REQUESTS = 10;
const DEFAULT_ASK_WINDOW_MS = 30000;

export function createAskRouter({
  answer = answerMatchQuestion,
  maxRequests = DEFAULT_ASK_MAX_REQUESTS,
  windowMs = DEFAULT_ASK_WINDOW_MS,
  now = () => Date.now()
} = {}) {
  const askRouter = Router();
  // Single-process in-memory sliding window (shared Redis limiter not configured in this deployment).
  const userWindows = new Map();

  function checkAskRateLimit(userId) {
    const current = now();
    if (userWindows.size > 5000) {
      for (const [uid, times] of userWindows.entries()) {
        const active = times.filter((t) => current - t < windowMs);
        if (active.length === 0) userWindows.delete(uid);
        else userWindows.set(uid, active);
      }
    }
    const timestamps = (userWindows.get(userId) || []).filter((t) => current - t < windowMs);
    if (timestamps.length >= maxRequests) {
      userWindows.set(userId, timestamps);
      return false;
    }
    timestamps.push(current);
    userWindows.set(userId, timestamps);
    return true;
  }

  askRouter.post("/:id/ask", requireAuth, async (req, res, next) => {
    try {
      if (!checkAskRateLimit(req.user.id)) {
        return res.status(429).json({ message: "Too many questions. Please wait a moment before asking again." });
      }
      const { id } = req.params;
      const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
      if (!question) {
        return res.status(400).json({ message: "Question is required" });
      }

      const answerText = await answer(id, question);
      return res.json({ answer: answerText });
    } catch (err) {
      return next(err);
    }
  });

  return askRouter;
}

export default createAskRouter();
