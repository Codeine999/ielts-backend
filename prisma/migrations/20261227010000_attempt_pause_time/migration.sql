-- AlterTable
ALTER TABLE "test_attempts" ADD COLUMN     "active_seconds" INTEGER,
ADD COLUMN     "paused_at" TIMESTAMP(3),
ADD COLUMN     "paused_seconds" INTEGER NOT NULL DEFAULT 0;
