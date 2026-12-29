import { z } from 'zod';
import { CefrLevelSchema, SkillSchema } from '../../../common/schemas/ielts.schema';

export const UpsertStudyGoalDtoSchema = z.object({
  testModule: z.enum(['academic', 'general_training']).optional(),
  targetOverallBand: z.number().min(1).max(9),
  targetReadingBand: z.number().min(1).max(9).nullable().optional(),
  targetListeningBand: z.number().min(1).max(9).nullable().optional(),
  targetWritingBand: z.number().min(1).max(9).nullable().optional(),
  targetSpeakingBand: z.number().min(1).max(9).nullable().optional(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dailyTargetMinutes: z.int().min(5).max(720).optional(),
  weeklyTargetTasks: z.int().min(1).max(50).optional(),
  preferredStudyDays: z.array(z.int().min(1).max(7)).min(1).optional(),
  notes: z.string().max(1000).nullable().optional(),
  generateTasks: z.boolean().optional(),
});

export type UpsertStudyGoalDto = z.infer<typeof UpsertStudyGoalDtoSchema>;

export const StudyPlanDtoSchema = z.object({
  startLevel: CefrLevelSchema,
  targetBand: z.number().min(4).max(9).multipleOf(0.5),
  testModule: z.enum(['academic', 'general_training']),
  months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  dailyMinutes: z.int().min(30).max(480).multipleOf(5),
  studyDays: z
    .array(z.int().min(1).max(7))
    .min(1)
    .transform((days) => [...new Set(days)].sort()),
  focusSkills: z.array(SkillSchema).max(4).default([]),
});

export type StudyPlanDto = z.infer<typeof StudyPlanDtoSchema>;

export const CreateStudyTaskDtoSchema = z.object({
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(2).max(255),
  taskType: z.enum(['mock_test', 'single_section', 'review_mistakes', 'vocab_review', 'lesson', 'custom']),
  skill: SkillSchema.nullable().optional(),
  targetTestId: z.string().nullable().optional(),
  targetSectionId: z.string().nullable().optional(),
  estimatedMinutes: z.int().min(5).max(240).optional(),
});

export type CreateStudyTaskDto = z.infer<typeof CreateStudyTaskDtoSchema>;

export const UpdateStudyTaskDtoSchema = z.object({
  title: z.string().min(2).max(255).optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(['pending', 'completed', 'skipped']).optional(),
  estimatedMinutes: z.int().min(5).max(240).optional(),
});

export type UpdateStudyTaskDto = z.infer<typeof UpdateStudyTaskDtoSchema>;

export const ListStudyTasksQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(['pending', 'completed', 'skipped']).optional(),
});

export type ListStudyTasksQuery = z.infer<typeof ListStudyTasksQuerySchema>;

export const StudyHeartbeatDtoSchema = z.object({
  sessionId: z.string().optional(),
  activityType: z.string().min(2).max(64),
  skill: SkillSchema.nullable().optional(),
  referenceId: z.string().nullable().optional(),
  elapsedSeconds: z.int().min(1).max(300).optional(),
});

export type StudyHeartbeatDto = z.infer<typeof StudyHeartbeatDtoSchema>;
