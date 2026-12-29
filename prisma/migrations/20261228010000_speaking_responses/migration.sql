CREATE TABLE "speaking_responses" (
    "id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "question_index" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "speaking_responses_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "speaking_responses_attempt_id_section_id_question_index_key" ON "speaking_responses"("attempt_id", "section_id", "question_index");

ALTER TABLE "speaking_responses" ADD CONSTRAINT "speaking_responses_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "test_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "speaking_responses" ADD CONSTRAINT "speaking_responses_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "test_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
