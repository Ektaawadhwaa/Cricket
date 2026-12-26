import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.js";
import { signToken } from "../middleware/auth.js";

const router = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const authWindows = new Map();

function authRateLimit(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  if (authWindows.size > 5000) {
    for (const [ip, timestamps] of authWindows.entries()) {
      const active = timestamps.filter((t) => now - t < 60000);
      if (active.length === 0) authWindows.delete(ip);
      else authWindows.set(ip, active);
    }
  }
  const hits = (authWindows.get(key) || []).filter((t) => now - t < 60000);
  if (hits.length >= 20) {
    authWindows.set(key, hits);
    return res.status(429).json({ message: "Too many auth requests. Try again shortly." });
  }
  hits.push(now);
  authWindows.set(key, hits);
  return next();
}

router.post("/signup", authRateLimit, async (req, res, next) => {
  try {
    const { email, password, name } = req.body || {};
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!trimmedName) {
      return res.status(400).json({ message: "Name is required" });
    }
    if (trimmedName.length > 80) {
      return res.status(400).json({ message: "Name must be 80 characters or fewer" });
    }
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_RE.test(normalizedEmail)) {
      return res.status(400).json({ message: "Valid email is required" });
    }
    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: "Password must be between 8 and 128 characters" });
    }
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(409).json({ message: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    // Role is always forced to "FAN" on signup; any role field in body is ignored.
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: String(name).trim(),
        role: "FAN"
      },
      select: { id: true, email: true, name: true, role: true }
    });

    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(409).json({ message: "Email is already registered" });
    }
    return next(err);
  }
});

router.post("/login", authRateLimit, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const safeUser = { id: user.id, email: user.email, name: user.name, role: user.role };
    const token = signToken(safeUser);
    return res.json({ token, user: safeUser });
  } catch (err) {
    return next(err);
  }
});

export default router;
