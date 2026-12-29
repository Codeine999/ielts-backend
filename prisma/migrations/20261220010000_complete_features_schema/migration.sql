-- CreateEnum
CREATE TYPE "question_group_kind" AS ENUM ('tfng', 'match', 'mcq', 'input', 'essay', 'speaking_prompt');

-- AlterTable: users
ALTER TABLE "users"
  ADD COLUMN "first_name" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "last_name" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "country" TEXT,
  ADD COLUMN "phone" TEXT;

-- CreateTable: guest_sessions
CREATE TABLE "guest_sessions" (
  "id" UUID NOT NULL,
  "token_hash" TEXT NOT NULL,
  "test_module" "ielts_module" NOT NULL DEFAULT 'academic',
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Bangkok',
  "claimed_by_user_id" UUID,
  "claimed_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3) NOT NULL,
  "last_active_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "guest_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "guest_sessions_token_hash_key" ON "guest_sessions"("token_hash");
CREATE INDEX "guest_sessions_expires_at_idx" ON "guest_sessions"("expires_at");
CREATE INDEX "guest_sessions_claimed_by_user_id_idx" ON "guest_sessions"("claimed_by_user_id");

ALTER TABLE "guest_sessions"
  ADD CONSTRAINT "guest_sessions_claimed_by_user_id_fkey"
  FOREIGN KEY ("claimed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: tests
ALTER TABLE "tests"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "module_label" TEXT,
  ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable: test_sections
ALTER TABLE "test_sections"
  ADD COLUMN "part_key" TEXT,
  ADD COLUMN "subtitle" TEXT,
  ADD COLUMN "intro" TEXT,
  ADD COLUMN "audio_url" TEXT,
  ADD COLUMN "transcript" TEXT,
  ADD COLUMN "answer_key" JSONB NOT NULL DEFAULT '{}';

-- CreateTable: section_passages
CREATE TABLE "section_passages" (
  "id" UUID NOT NULL,
  "section_id" UUID NOT NULL,
  "passage_order" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "note" TEXT,
  "paragraphs" JSONB NOT NULL DEFAULT '[]',

  CONSTRAINT "section_passages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "section_passages_section_id_passage_order_key"
  ON "section_passages"("section_id", "passage_order");

ALTER TABLE "section_passages"
  ADD CONSTRAINT "section_passages_section_id_fkey"
  FOREIGN KEY ("section_id") REFERENCES "test_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: question_groups
CREATE TABLE "question_groups" (
  "id" UUID NOT NULL,
  "section_id" UUID NOT NULL,
  "group_order" INTEGER NOT NULL,
  "kind" "question_group_kind" NOT NULL,
  "title" TEXT NOT NULL,
  "instruction" TEXT NOT NULL,
  "list" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "choices" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "tech" TEXT,

  CONSTRAINT "question_groups_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "question_groups_section_id_group_order_key"
  ON "question_groups"("section_id", "group_order");

ALTER TABLE "question_groups"
  ADD CONSTRAINT "question_groups_section_id_fkey"
  FOREIGN KEY ("section_id") REFERENCES "test_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: questions
ALTER TABLE "questions"
  ADD COLUMN "group_id" UUID,
  ADD COLUMN "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "teach" JSONB;

CREATE INDEX "questions_group_id_idx" ON "questions"("group_id");

ALTER TABLE "questions"
  ADD CONSTRAINT "questions_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "question_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: test_attempts
ALTER TABLE "test_attempts"
  ALTER COLUMN "user_id" DROP NOT NULL,
  ADD COLUMN "guest_session_id" UUID,
  ADD COLUMN "selected_parts" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "strokes" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "result_breakdown" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "test_attempts" DROP CONSTRAINT "test_attempts_test_id_fkey";
ALTER TABLE "test_attempts"
  ADD CONSTRAINT "test_attempts_test_id_fkey"
  FOREIGN KEY ("test_id") REFERENCES "tests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "test_attempts"
  ADD CONSTRAINT "test_attempts_guest_session_id_fkey"
  FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "test_attempts_guest_session_id_test_id_started_at_idx"
  ON "test_attempts"("guest_session_id", "test_id", "started_at" DESC);

CREATE INDEX "test_attempts_guest_session_id_skill_status_idx"
  ON "test_attempts"("guest_session_id", "skill", "status");

CREATE INDEX idx_guest_attempts_active_history
  ON test_attempts (guest_session_id, skill, started_at DESC)
  WHERE deleted_at IS NULL AND guest_session_id IS NOT NULL;

-- AlterTable: attempt_answers
ALTER TABLE "attempt_answers"
  ADD COLUMN "crossed_options" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "attempt_answers" DROP CONSTRAINT "attempt_answers_question_id_fkey";
ALTER TABLE "attempt_answers"
  ADD CONSTRAINT "attempt_answers_question_id_fkey"
  FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: attempt_submissions
ALTER TABLE "attempt_submissions" DROP CONSTRAINT "attempt_submissions_section_id_fkey";
ALTER TABLE "attempt_submissions"
  ADD CONSTRAINT "attempt_submissions_section_id_fkey"
  FOREIGN KEY ("section_id") REFERENCES "test_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: study_goals
ALTER TABLE "study_goals"
  ALTER COLUMN "user_id" DROP NOT NULL,
  ADD COLUMN "guest_session_id" UUID,
  ADD COLUMN "test_module" "ielts_module" NOT NULL DEFAULT 'academic',
  ADD COLUMN "notes" TEXT;

ALTER TABLE "study_goals"
  ADD CONSTRAINT "study_goals_guest_session_id_fkey"
  FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "study_goals_guest_session_id_is_active_idx"
  ON "study_goals"("guest_session_id", "is_active");

DROP INDEX IF EXISTS "idx_one_active_goal_per_user";

CREATE UNIQUE INDEX "idx_one_active_goal_per_user"
  ON "study_goals" ("user_id")
  WHERE is_active = true AND user_id IS NOT NULL;

CREATE UNIQUE INDEX "idx_one_active_goal_per_guest"
  ON "study_goals" ("guest_session_id")
  WHERE is_active = true AND guest_session_id IS NOT NULL;
