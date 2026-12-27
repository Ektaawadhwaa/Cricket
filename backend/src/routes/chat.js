import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { moderateChatMessage } from "../lib/ai.js";
import { isBasicAbusiveMessage } from "../lib/chatModeration.js";
import { broadcastToMatch } from "../ws/hub.js";

const router = Router();

// Rate limit: max 5 messages per user per 10 seconds
const userWindows = new Map();

function checkRateLimit(userId) {
  const now = Date.now();
  if (userWindows.size > 5000) {
    for (const [uid, times] of userWindows.entries()) {
      const active = times.filter((t) => now - t < 10000);
      if (active.length === 0) userWindows.delete(uid);
      else userWindows.set(uid, active);
    }
  }
  const timestamps = (userWindows.get(userId) || []).filter((t) => now - t < 10000);
  if (timestamps.length >= 5) {
    userWindows.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  userWindows.set(userId, timestamps);
  return true;
}

export function createChatRouter({
  moderate = moderateChatMessage,
  createMessage = (data) => prisma.chatMessage.create({ data, select: { id: true, name: true, text: true, createdAt: true } }),
  broadcast = broadcastToMatch
} = {}) {
  const chatRouter = Router();

  chatRouter.post("/:id/chat", requireAuth, async (req, res, next) => {
    try {
      const { id } = req.params;
      const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";

      if (!text) {
        return res.status(400).json({ message: "Message text is required" });
      }
      if (text.length > 300) {
        return res.status(400).json({ message: "Message must be 300 characters or fewer" });
      }

      if (!checkRateLimit(req.user.id)) {
        return res.status(429).json({ message: "Rate limit exceeded: max 5 messages per 10 seconds" });
      }

      let moderation;
      try {
        moderation = await moderate(text);
      } catch {
        console.warn("[chat] Moderation threw unexpected error");
        moderation = { allowed: false, unavailable: true, reason: "moderation_error" };
      }
      if (!moderation || typeof moderation.allowed !== "boolean" || typeof moderation.unavailable !== "boolean") {
        moderation = { allowed: false, unavailable: true, reason: "invalid_response" };
      }
      if (moderation.unavailable) {
        console.warn(`[chat] Moderation unavailable: ${moderation.reason}`);
        if (isBasicAbusiveMessage(text)) {
          return res.status(422).json({
            message: "Message blocked by chat moderation",
            moderation: "basic"
          });
        }
        moderation = { allowed: true, unavailable: false, mode: "basic" };
      }
      if (!moderation.allowed) {
        return res.status(422).json({ message: "Message blocked by chat moderation", moderation: "ai" });
      }

      const message = await createMessage({
        matchId: id,
        userId: req.user.id,
        name: req.user.name,
        text
      });

      broadcast(id, { type: "chat", ...message });
      return res.status(201).json({
        message,
        moderation: moderation.mode === "basic" ? "basic" : "ai"
      });
    } catch (err) {
      return next(err);
    }
  });

  return chatRouter;
}

export default createChatRouter();
