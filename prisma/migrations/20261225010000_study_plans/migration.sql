-- Study plans: how a goal was calculated, and the daily tasks generated from it
CREATE TYPE "cefr_level" AS ENUM ('A1', 'A2', 'B1', 'B2', 'C1', 'C2');

ALTER TABLE "study_goals"
    ADD COLUMN "start_level" "cefr_level",
    ADD COLUMN "duration_months" INTEGER,
    ADD COLUMN "start_date" DATE,
    ADD COLUMN "end_date" DATE,
    ADD COLUMN "focus_skills" "ielts_skill"[] DEFAULT ARRAY[]::"ielts_skill"[],
    ADD COLUMN "hours_needed" INTEGER;

ALTER TABLE "study_plan_tasks"
    ADD COLUMN "description" TEXT,
    ADD COLUMN "href" TEXT,
    ADD COLUMN "phase" TEXT,
    ADD COLUMN "content_key" TEXT,
    ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0;
