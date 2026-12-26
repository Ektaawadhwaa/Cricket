-- AlterTable
ALTER TABLE "Ball" ADD COLUMN IF NOT EXISTS "commentaryIsAi" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Innings" ADD COLUMN IF NOT EXISTS "summary" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiDailyUsage" (
    "dateKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiDailyUsage_pkey" PRIMARY KEY ("dateKey")
);
