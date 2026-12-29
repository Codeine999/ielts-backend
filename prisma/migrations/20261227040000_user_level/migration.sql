-- Learner level: XP in hundredths of a level, and the skills already done towards the next full test.
ALTER TABLE "user_profiles"
  ADD COLUMN "xp_hundredths" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "full_test_skills" "ielts_skill"[] NOT NULL DEFAULT ARRAY[]::"ielts_skill"[];
