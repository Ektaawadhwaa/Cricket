import "dotenv/config";
import http from "http";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { attachWebSocketHub } from "./ws/hub.js";
import { startDemoSimulator } from "./simulator/demoSimulator.js";

const PORT = Number(process.env.PORT) || 5000;
const app = createApp();
const server = http.createServer(app);

if (!process.env.GEMINI_API_KEY) {
  console.warn("[ai] GEMINI_API_KEY is missing; AI features will use available fallbacks.");
}

attachWebSocketHub(server);

async function start() {
  await prisma.$connect();
  await startDemoSimulator();

  server.listen(PORT, () => {
    console.log(`[server] Krikbuzz Live backend listening on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error("[server] Failed to start:", err);
  process.exit(1);
});
