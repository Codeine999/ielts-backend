import { z } from 'zod';

const Band = z.number().min(0).max(9).multipleOf(0.5);

/**
 * What any grader must return. The same schemas can be sent to a model as its output format and
 * are used to check what comes back, so a provider cannot store a malformed score.
 */
export const WritingAssessmentSchema = z.object({
  wordCount: z.int().min(0),
  bandScore: Band,
  rubricScores: z.object({
    taskAchievementOrResponse: Band,
    coherenceAndCohesion: Band,
    lexicalResource: Band,
    grammaticalRangeAndAccuracy: Band,
  }),
  feedback: z.object({
    /** Language a model wrote in. Missing from the rule-based estimate and from older feedback. */
    language: z.enum(['th', 'en']).optional(),
    summary: z.string(),
    /** Why each criterion got its band. null from the rule-based estimate, which has no reasons. */
    criterionNotes: z
      .object({
        taskAchievementOrResponse: z.string(),
        coherenceAndCohesion: z.string(),
        lexicalResource: z.string(),
        grammaticalRangeAndAccuracy: z.string(),
      })
      .nullable(),
    strengths: z.array(z.string()),
    improvements: z.array(z.string()),
    /** `quote` is copied from the essay exactly, so a client can mark it in the text. */
    corrections: z.array(z.object({ quote: z.string(), correction: z.string(), reason: z.string() })),
    wordCountCheck: z.object({ wordCount: z.int(), minWords: z.int(), metMinimum: z.boolean() }),
    keyPointsMatched: z.array(z.string()),
    keyPointsMissing: z.array(z.string()),
    sampleAnswer: z.string().nullable(),
  }),
  model: z.string().min(1),
});
export type WritingAssessment = z.infer<typeof WritingAssessmentSchema>;

export const SpeakingAssessmentSchema = z.object({
  wordCount: z.int().min(0),
  bandScore: Band,
  rubricScores: z.object({
    fluencyAndCoherence: Band,
    lexicalResource: Band,
    grammaticalRangeAndAccuracy: Band,
    pronunciation: Band,
  }),
  feedback: z.object({
    summary: z.string(),
    strengths: z.array(z.string()),
    improvements: z.array(z.string()),
    sampleAnswer: z.string().nullable(),
  }),
  model: z.string().min(1),
});
export type SpeakingAssessment = z.infer<typeof SpeakingAssessmentSchema>;

export const TranscriptionSchema = z.object({
  text: z.string(),
  durationSeconds: z.number().min(0),
  /** Word timings, for pauses and speaking speed. */
  words: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() })).default([]),
  model: z.string().min(1),
});
export type Transcription = z.infer<typeof TranscriptionSchema>;

export const SpeechAudioSchema = z.object({
  audioUrl: z.url(),
  durationSeconds: z.number().positive(),
  model: z.string().min(1),
});
export type SpeechAudio = z.infer<typeof SpeechAudioSchema>;
