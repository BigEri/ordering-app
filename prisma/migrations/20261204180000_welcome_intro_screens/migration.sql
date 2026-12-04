-- AlterTable
ALTER TABLE "RestaurantWelcome" ADD COLUMN "screensJson" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "RestaurantWelcome" ADD COLUMN "rotateIntervalSec" INTEGER NOT NULL DEFAULT 15;
