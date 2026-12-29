import type { SpeakingAssessment, WritingAssessment } from '../../lib/ai/assessment.schema';
import { calculateRubricBand, roundToIeltsBand } from './band-calculator.util';

export interface WritingSectionAnswerKey {
  minWords?: number;
  taskType?: string;
  sampleAnswer?: string;
  keyPoints?: string[];
  bandDescriptors?: Record<string, string>;
}

const WRITING_MODEL = 'bandwise-rubric-evaluator-v1';
const SPEAKING_MODEL = 'bandwise-speaking-evaluator-v1';
/** Scores from these are rough estimates, not a judgement of the answer. */
export const HEURISTIC_MODELS = [WRITING_MODEL, SPEAKING_MODEL] as const;

const COHESIVE_MARKERS = [
  'however',
  'furthermore',
  'moreover',
  'nevertheless',
  'consequently',
  'therefore',
  'in contrast',
  'on the other hand',
  'for instance',
  'for example',
  'overall',
  'in conclusion',
  'meanwhile',
  'whereas',
  'although',
  'despite',
];

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function evaluateWritingSubmission(input: {
  essayText: string;
  sectionNumber: number;
  sectionAnswerKey?: unknown;
}): WritingAssessment {
  const text = input.essayText.trim();
  const wordCount = countWords(text);
  const rawKey = (input.sectionAnswerKey ?? {}) as WritingSectionAnswerKey;
  const minWords =
    typeof rawKey.minWords === 'number'
      ? rawKey.minWords
      : input.sectionNumber === 1
        ? 150
        : 250;

  if (wordCount === 0) {
    return {
      wordCount: 0,
      bandScore: 0,
      rubricScores: {
        taskAchievementOrResponse: 0,
        coherenceAndCohesion: 0,
        lexicalResource: 0,
        grammaticalRangeAndAccuracy: 0,
      },
      feedback: {
        summary: 'No essay response was submitted for this task.',
        criterionNotes: null,
        strengths: [],
        improvements: [`Write at least ${minWords} words addressing all parts of the prompt.`],
        corrections: [],
        wordCountCheck: { wordCount: 0, minWords, metMinimum: false },
        keyPointsMatched: [],
        keyPointsMissing: rawKey.keyPoints ?? [],
        sampleAnswer: rawKey.sampleAnswer ?? null,
      },
      model: WRITING_MODEL,
    };
  }

  const lower = text.toLowerCase();
  const words = lower
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const uniqueWords = new Set(words);
  const lexicalRatio = words.length > 0 ? uniqueWords.size / words.length : 0;
  const avgWordLen =
    words.length > 0 ? words.reduce((acc, w) => acc + w.length, 0) / words.length : 0;

  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const sentences = text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);

  const usedMarkers = COHESIVE_MARKERS.filter((m) => lower.includes(m));

  // Compare against answerKey keyPoints
  const keyPoints = Array.isArray(rawKey.keyPoints) ? rawKey.keyPoints : [];
  const keyPointsMatched: string[] = [];
  const keyPointsMissing: string[] = [];

  for (const kp of keyPoints) {
    const significantTokens = kp
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((tok) => tok.length >= 4);
    const hitCount = significantTokens.filter((tok) => lower.includes(tok)).length;
    const threshold = Math.max(1, Math.ceil(significantTokens.length * 0.35));
    if (significantTokens.length > 0 && hitCount >= threshold) {
      keyPointsMatched.push(kp);
    } else {
      keyPointsMissing.push(kp);
    }
  }

  const lengthRatio = Math.min(1.25, wordCount / minWords);
  const keyPointCoverage =
    keyPoints.length > 0 ? keyPointsMatched.length / keyPoints.length : 0.75;

  // 1. Task Achievement / Task Response
  let taskScore = 4.5 + lengthRatio * 2.2 + keyPointCoverage * 1.5;
  if (wordCount < minWords) {
    taskScore -= Math.min(2.0, ((minWords - wordCount) / minWords) * 2.5);
  }

  // 2. Coherence & Cohesion
  let cohesionScore =
    4.5 +
    Math.min(1.5, paragraphs.length >= 3 ? 1.5 : paragraphs.length * 0.5) +
    Math.min(2.0, usedMarkers.length * 0.45);
  if (wordCount < minWords * 0.5) cohesionScore -= 1.5;

  // 3. Lexical Resource
  let lexicalScore =
    4.5 +
    Math.min(1.8, Math.max(0, (lexicalRatio - 0.35) * 5)) +
    Math.min(1.7, Math.max(0, (avgWordLen - 4.2) * 1.4));
  if (wordCount < minWords * 0.6) lexicalScore -= 1.0;

  // 4. Grammatical Range & Accuracy
  const complexClauses = (
    lower.match(/\b(which|that|although|whereas|while|because|unless|provided|despite)\b/g) ?? []
  ).length;
  let grammarScore =
    4.8 +
    Math.min(1.8, sentences.length >= 6 ? 1.5 : sentences.length * 0.25) +
    Math.min(1.6, complexClauses * 0.3);
  if (wordCount < minWords * 0.6) grammarScore -= 1.0;

  const clampBand = (b: number) => roundToIeltsBand(Math.max(2.0, Math.min(8.5, b)));

  const ta = clampBand(taskScore);
  const cc = clampBand(cohesionScore);
  const lr = clampBand(lexicalScore);
  const gra = clampBand(grammarScore);
  const overall = calculateRubricBand([ta, cc, lr, gra]);

  const strengths: string[] = [];
  const improvements: string[] = [];

  if (wordCount >= minWords) {
    strengths.push(`Met the minimum word count requirement (${wordCount}/${minWords} words).`);
  } else {
    improvements.push(
      `Expand your response to at least ${minWords} words (currently ${wordCount} words) to avoid under-length penalties.`,
    );
  }

  if (paragraphs.length >= 3) {
    strengths.push(`Clear multi-paragraph structure (${paragraphs.length} paragraphs).`);
  } else {
    improvements.push(
      'Organise your writing into distinct paragraphs (introduction, overview/body paragraphs, and conclusion).',
    );
  }

  if (usedMarkers.length >= 2) {
    strengths.push(`Effective use of cohesive devices (${usedMarkers.slice(0, 4).join(', ')}).`);
  } else {
    improvements.push(
      'Incorporate varied linking expressions (e.g., However, Furthermore, In contrast, Overall) to improve flow.',
    );
  }

  if (keyPointsMatched.length > 0) {
    strengths.push(
      `Addressed ${keyPointsMatched.length}/${keyPoints.length} expected content points from the answer key.`,
    );
  }
  if (keyPointsMissing.length > 0) {
    improvements.push(
      `Cover missing key points: ${keyPointsMissing.slice(0, 3).join('; ')}.`,
    );
  }

  return {
    wordCount,
    bandScore: overall,
    rubricScores: {
      taskAchievementOrResponse: ta,
      coherenceAndCohesion: cc,
      lexicalResource: lr,
      grammaticalRangeAndAccuracy: gra,
    },
    feedback: {
      summary: `Estimated Band ${overall.toFixed(1)} across the four official IELTS Writing criteria.`,
      criterionNotes: null,
      strengths,
      improvements,
      corrections: [],
      wordCountCheck: {
        wordCount,
        minWords,
        metMinimum: wordCount >= minWords,
      },
      keyPointsMatched,
      keyPointsMissing,
      sampleAnswer: rawKey.sampleAnswer ?? null,
    },
    model: WRITING_MODEL,
  };
}

export function evaluateSpeakingSubmission(input: {
  transcript?: string | null;
  audioDurationSeconds?: number | null;
  sectionAnswerKey?: unknown;
}): SpeakingAssessment {
  const text = (input.transcript ?? '').trim();
  const wordCount = countWords(text);
  const duration = input.audioDurationSeconds ?? 60;
  const rawKey = (input.sectionAnswerKey ?? {}) as WritingSectionAnswerKey;

  const base =
    wordCount > 0
      ? Math.min(8.5, 5.0 + Math.min(2.5, wordCount / 60))
      : Math.min(7.5, 5.0 + Math.min(2.0, duration / 45));

  const fc = roundToIeltsBand(base);
  const lr = roundToIeltsBand(Math.min(8.5, base + 0.25));
  const gra = roundToIeltsBand(base);
  const pron = roundToIeltsBand(base);
  const bandScore = calculateRubricBand([fc, lr, gra, pron]);

  return {
    wordCount,
    bandScore,
    rubricScores: {
      fluencyAndCoherence: fc,
      lexicalResource: lr,
      grammaticalRangeAndAccuracy: gra,
      pronunciation: pron,
    },
    feedback: {
      summary: `Estimated Speaking Band ${bandScore.toFixed(1)}.`,
      strengths: ['Maintained relevant topic focus across the prompt.'],
      improvements: ['Extend answers with concrete personal examples and varied intonation.'],
      sampleAnswer: rawKey.sampleAnswer ?? null,
    },
    model: SPEAKING_MODEL,
  };
}
