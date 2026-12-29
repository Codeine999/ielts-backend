-- AlterTable
ALTER TABLE "user_profiles" ADD COLUMN     "academic_listening_band" DECIMAL(2,1),
ADD COLUMN     "academic_overall_band" DECIMAL(2,1),
ADD COLUMN     "academic_reading_band" DECIMAL(2,1),
ADD COLUMN     "academic_speaking_band" DECIMAL(2,1),
ADD COLUMN     "academic_writing_band" DECIMAL(2,1),
ADD COLUMN     "general_listening_band" DECIMAL(2,1),
ADD COLUMN     "general_overall_band" DECIMAL(2,1),
ADD COLUMN     "general_reading_band" DECIMAL(2,1),
ADD COLUMN     "general_speaking_band" DECIMAL(2,1),
ADD COLUMN     "general_writing_band" DECIMAL(2,1);
