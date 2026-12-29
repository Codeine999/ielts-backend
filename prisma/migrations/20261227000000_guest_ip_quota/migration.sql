-- AlterTable
ALTER TABLE "test_attempts" ADD COLUMN     "guest_ip_hash" TEXT;

-- CreateIndex
CREATE INDEX "test_attempts_guest_ip_hash_started_at_idx" ON "test_attempts"("guest_ip_hash", "started_at");
