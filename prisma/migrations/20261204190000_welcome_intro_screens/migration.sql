-- Idempotent: preview Neon may already have these columns from an earlier apply.
ALTER TABLE "RestaurantWelcome" ADD COLUMN IF NOT EXISTS "screensJson" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "RestaurantWelcome" ADD COLUMN IF NOT EXISTS "rotateIntervalSec" INTEGER NOT NULL DEFAULT 15;
