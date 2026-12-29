import { z } from 'zod';

export const StartAttemptDtoSchema = z.object({
  /** Chosen by the client so that a repeated request returns the same attempt. */
  id: z.uuid().optional(),
  testId: z.string().min(1),
  sectionId: z.string().nullable().optional(),
  partIndex: z.int().min(0).optional(),
  selectedParts: z.array(z.int().min(0)).optional(),
  isTimed: z.boolean().optional(),
});

export type StartAttemptDto = z.infer<typeof StartAttemptDtoSchema>;

export const AnswerItemDtoSchema = z.object({
  questionId: z.string().optional(),
  questionNumber: z.int().min(1).optional(),
  userAnswer: z.string().nullable().optional(),
  isFlagged: z.boolean().optional(),
  crossedOptions: z.array(z.string()).optional(),
});

export const EssayItemDtoSchema = z.object({
  sectionId: z.string().optional(),
  sectionNumber: z.int().min(1).optional(),
  essayText: z.string(),
});

export const SaveAttemptProgressDtoSchema = z.object({
  answers: z.array(AnswerItemDtoSchema).optional(),
  answersMap: z.record(z.string(), z.string().nullable()).optional(),
  flags: z.array(z.int().min(1)).optional(),
  crossedMap: z.record(z.string(), z.array(z.string())).optional(),
  essays: z.array(EssayItemDtoSchema).optional(),
  highlights: z.any().optional(),
  strokes: z.any().optional(),
  timeSpentSeconds: z.int().min(0).optional(),
  remainingSeconds: z.int().min(0).nullable().optional(),
});

export type SaveAttemptProgressDto = z.infer<typeof SaveAttemptProgressDtoSchema>;

export const SubmitAttemptDtoSchema = z.object({
    /** One-shot submit only: chosen by the client so that a repeated request returns the same attempt. */
    id: z.uuid().optional(),
    answers: z.array(AnswerItemDtoSchema).optional(),
    answersMap: z.record(z.string(), z.string().nullable()).optional(),
    flags: z.array(z.int().min(1)).optional(),
    crossedMap: z.record(z.string(), z.array(z.string())).optional(),
    essays: z.array(EssayItemDtoSchema).optional(),
    highlights: z.any().optional(),
    strokes: z.any().optional(),
    timeSpentSeconds: z.int().min(0).optional(),
    remainingSeconds: z.int().min(0).nullable().optional(),
    sectionId: z.string().nullable().optional(),
    partIndex: z.int().min(0).optional(),
    selectedParts: z.array(z.int().min(0)).optional(),
    isTimed: z.boolean().optional(),
  }).optional();

export type SubmitAttemptDto = z.infer<typeof SubmitAttemptDtoSchema>;

export const ListAttemptsQuerySchema = z.object({
  skill: z.enum(['reading', 'listening', 'writing', 'speaking']).optional(),
  status: z.enum(['in_progress', 'submitted', 'grading', 'graded', 'grading_failed']).optional(),
  testId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListAttemptsQuery = z.infer<typeof ListAttemptsQuerySchema>;
