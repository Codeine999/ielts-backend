import type { IeltsModule, IeltsSkill, TestFormat } from '../../generated/prisma/client';

/**
 * Rounds any numeric band average to the official IELTS 0.5 increment scale:
 * - .00 .. <.25 -> .0
 * - .25 .. <.75 -> .5  (note: exact .25 rounds UP to .5)
 * - .75 .. <1.0 -> 1.0 (note: exact .75 rounds UP to next whole band)
 */
export function roundToIeltsBand(rawScore: number): number {
  if (!Number.isFinite(rawScore) || rawScore <= 0) return 0.0;
  if (rawScore >= 9) return 9.0;
  return Math.floor(rawScore * 2 + 0.5 + 1e-9) / 2;
}

/**
 * Official IELTS Listening conversion table (0-40 correct -> Band 0.0-9.0)
 */
export function calculateListeningBand(correctCount: number): number {
  const score = clampRawScore(correctCount);
  if (score >= 39) return 9.0;
  if (score >= 37) return 8.5;
  if (score >= 35) return 8.0;
  if (score >= 32) return 7.5;
  if (score >= 30) return 7.0;
  if (score >= 26) return 6.5;
  if (score >= 23) return 6.0;
  if (score >= 18) return 5.5;
  if (score >= 16) return 5.0;
  if (score >= 13) return 4.5;
  if (score >= 10) return 4.0;
  if (score >= 8) return 3.5;
  if (score >= 6) return 3.0;
  if (score >= 4) return 2.5;
  if (score >= 2) return 2.0;
  if (score === 1) return 1.0;
  return 0.0;
}

/**
 * Official IELTS Academic Reading conversion table (0-40 correct -> Band 0.0-9.0)
 */
export function calculateAcademicReadingBand(correctCount: number): number {
  const score = clampRawScore(correctCount);
  if (score >= 39) return 9.0;
  if (score >= 37) return 8.5;
  if (score >= 35) return 8.0;
  if (score >= 33) return 7.5;
  if (score >= 30) return 7.0;
  if (score >= 27) return 6.5;
  if (score >= 23) return 6.0;
  if (score >= 19) return 5.5;
  if (score >= 15) return 5.0;
  if (score >= 13) return 4.5;
  if (score >= 10) return 4.0;
  if (score >= 8) return 3.5;
  if (score >= 6) return 3.0;
  if (score >= 4) return 2.5;
  if (score >= 2) return 2.0;
  if (score === 1) return 1.0;
  return 0.0;
}

/**
 * Official IELTS General Training Reading conversion table (0-40 correct -> Band 0.0-9.0)
 */
export function calculateGeneralTrainingReadingBand(correctCount: number): number {
  const score = clampRawScore(correctCount);
  if (score >= 40) return 9.0;
  if (score === 39) return 8.5;
  if (score >= 37) return 8.0;
  if (score === 36) return 7.5;
  if (score >= 34) return 7.0;
  if (score >= 32) return 6.5;
  if (score >= 30) return 6.0;
  if (score >= 27) return 5.5;
  if (score >= 23) return 5.0;
  if (score >= 19) return 4.5;
  if (score >= 15) return 4.0;
  if (score >= 12) return 3.5;
  if (score >= 9) return 3.0;
  if (score >= 6) return 2.5;
  if (score >= 3) return 2.0;
  if (score >= 1) return 1.0;
  return 0.0;
}

function clampRawScore(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(40, Math.round(raw)));
}

export interface ObjectiveBandInput {
  skill: IeltsSkill;
  module: IeltsModule;
  format?: TestFormat;
  sectionId?: string | null;
  correctCount: number;
  totalQuestions: number;
}

/**
 * Calculates the Band Score for Reading / Listening attempts.
 * Rule: Single-section attempts (`sectionId !== null` or `format === 'single_section'`)
 * always return `null` (only `correctCount / totalQuestions` is recorded).
 */
export function calculateObjectiveAttemptBand(input: ObjectiveBandInput): number | null {
  if (input.sectionId !== null && input.sectionId !== undefined) {
    return null;
  }

  if (input.format === 'single_section') {
    return null;
  }

  if (input.skill !== 'reading' && input.skill !== 'listening') {
    return null;
  }

  if (input.totalQuestions <= 0) {
    return 0.0;
  }

  return estimateObjectiveBand({ ...input, skill: input.skill });
}

/** Band for any number of Reading or Listening questions, scaled to a 40-question paper. */
export function estimateObjectiveBand(input: {
  skill: 'reading' | 'listening';
  module: IeltsModule;
  correctCount: number;
  totalQuestions: number;
}): number {
  const outOf40 = input.totalQuestions > 0 ? Math.round((input.correctCount / input.totalQuestions) * 40) : 0;
  if (input.skill === 'listening') return calculateListeningBand(outOf40);
  return input.module === 'general_training'
    ? calculateGeneralTrainingReadingBand(outOf40)
    : calculateAcademicReadingBand(outOf40);
}

export interface BandedAttempt {
  skill: IeltsSkill;
  bandScore: unknown;
  resultBreakdown: unknown;
  correctCount: number | null;
  totalQuestions: number;
  test: { module: IeltsModule };
}

/** Best band available for a finished attempt: the official one, else the stored or computed estimate. */
export function effectiveBand(attempt: BandedAttempt): number | null {
  if (attempt.bandScore !== null) return Number(attempt.bandScore);
  const { estimatedBand } = (attempt.resultBreakdown ?? {}) as { estimatedBand?: unknown };
  if (typeof estimatedBand === 'number') return estimatedBand;
  const { skill, correctCount, totalQuestions } = attempt;
  if ((skill !== 'reading' && skill !== 'listening') || correctCount === null || totalQuestions <= 0) return null;
  return estimateObjectiveBand({ skill, module: attempt.test.module, correctCount, totalQuestions });
}

/**
 * Official IELTS Overall Band Score from all 4 skills.
 */
export function calculateOverallBand(skills: {
  reading: number;
  listening: number;
  writing: number;
  speaking: number;
}): number {
  const mean = (skills.reading + skills.listening + skills.writing + skills.speaking) / 4;
  return roundToIeltsBand(mean);
}

/**
 * Estimates Overall Band when 1..4 skill scores are available (e.g., Analytics Overview).
 */
export function estimateOverallBand(
  scores: ReadonlyArray<number | null | undefined>,
): number | null {
  const valid = scores.filter(
    (score): score is number => typeof score === 'number' && Number.isFinite(score),
  );
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, s) => acc + s, 0);
  return roundToIeltsBand(sum / valid.length);
}

/**
 * Calculates Writing or Speaking Band from the 4 IELTS assessment criteria.
 */
export function calculateRubricBand(criteriaScores: readonly [number, number, number, number]): number {
  const mean =
    (criteriaScores[0] + criteriaScores[1] + criteriaScores[2] + criteriaScores[3]) / 4;
  return roundToIeltsBand(mean);
}
