import { z } from 'zod';

export const GradeWritingDtoSchema = z.object({
  attemptId: z.string().min(1),
  sectionId: z.string().min(1),
  essayText: z.string().min(1).optional(),
});

export type GradeWritingDto = z.infer<typeof GradeWritingDtoSchema>;

export const PresignSpeakingAudioDtoSchema = z.object({
  attemptId: z.string().min(1),
  sectionId: z.string().min(1),
  contentType: z.string().min(3),
});

export type PresignSpeakingAudioDto = z.infer<typeof PresignSpeakingAudioDtoSchema>;

export const GradeSpeakingDtoSchema = z.object({
  attemptId: z.string().min(1),
  sectionId: z.string().min(1),
  audioUrl: z.string().optional(),
  audioDurationSeconds: z.int().min(1).optional(),
  transcript: z.string().optional(),
});

export type GradeSpeakingDto = z.infer<typeof GradeSpeakingDtoSchema>;

export const TranscribeSpeakingDtoSchema = z.object({
  attemptId: z.uuid(),
  audioUrl: z.url(),
});

export type TranscribeSpeakingDto = z.infer<typeof TranscribeSpeakingDtoSchema>;
