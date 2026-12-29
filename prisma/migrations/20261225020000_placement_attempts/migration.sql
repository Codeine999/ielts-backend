-- CreateTable
CREATE TABLE "placement_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "version" INTEGER NOT NULL,
    "answers" JSONB NOT NULL,
    "self_assessment" JSONB NOT NULL DEFAULT '{}',
    "level" "cefr_level" NOT NULL,
    "low_level" "cefr_level" NOT NULL,
    "high_level" "cefr_level" NOT NULL,
    "position" DECIMAL(4,3) NOT NULL,
    "areas" JSONB NOT NULL,
    "correct_count" INTEGER NOT NULL,
    "total_questions" INTEGER NOT NULL,
    "time_spent_seconds" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "placement_attempts_user_id_created_at_idx" ON "placement_attempts"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "placement_attempts_guest_session_id_created_at_idx" ON "placement_attempts"("guest_session_id", "created_at");

-- AddForeignKey
ALTER TABLE "placement_attempts" ADD CONSTRAINT "placement_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_attempts" ADD CONSTRAINT "placement_attempts_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

