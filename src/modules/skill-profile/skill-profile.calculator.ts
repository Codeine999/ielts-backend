import type { CefrLevel } from '../../generated/prisma/client';
import { CEFR_LEVELS, bandAtPosition, levelAt, positionOfBand } from '../../common/utils/cefr.util';
import { roundToIeltsBand } from '../../common/utils/band-calculator.util';

/** Corners of the hexagon, clockwise from the top. */
export const PROFILE_AXES = ['reading', 'listening', 'speaking', 'writing', 'grammar', 'vocabulary'] as const;
export type ProfileAxis = (typeof PROFILE_AXES)[number];

/** Strongest evidence first: exam attempts, then the placement test, then the learner's own rating. */
export type ProfileSource = 'attempts' | 'placement' | 'self';

export interface AttemptEvidence {
  skill: ProfileAxis;
  band: number;
  totalQuestions: number;
  answeredCount: number;
  submittedAt: Date;
}

export interface PlacementEvidence {
  createdAt: string;
  areas: Partial<Record<ProfileAxis, { position: number; total: number }>>;
  selfAssessment: Partial<Record<ProfileAxis, CefrLevel>>;
}

export interface ProfileEvidence {
  attempts: AttemptEvidence[];
  placement: PlacementEvidence | null;
  /** Target band per axis, from the active goal. */
  targets: Partial<Record<ProfileAxis, number>>;
}

const RECENT_ATTEMPTS = 3;
const MIN_QUESTIONS = 10;

/** An attempt says something about the learner only if most of it was answered. */
const counts = (a: AttemptEvidence) =>
  a.totalQuestions === 0 || (a.totalQuestions >= MIN_QUESTIONS && a.answeredCount * 2 >= a.totalQuestions);

function measure(axis: ProfileAxis, { attempts, placement }: ProfileEvidence) {
  const recent = attempts
    .filter((a) => a.skill === axis && counts(a))
    .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())
    .slice(0, RECENT_ATTEMPTS);
  if (recent.length > 0) {
    const band = roundToIeltsBand(recent.reduce((sum, a) => sum + a.band, 0) / recent.length);
    return {
      source: 'attempts' as const,
      position: positionOfBand(band),
      band,
      sampleSize: recent.length,
      measuredAt: recent[0]!.submittedAt.toISOString(),
    };
  }
  const area = placement?.areas[axis];
  if (placement && area)
    return {
      source: 'placement' as const,
      position: area.position,
      band: bandAtPosition(area.position),
      sampleSize: area.total,
      measuredAt: placement.createdAt,
    };
  const rated = placement?.selfAssessment[axis];
  if (placement && rated)
    return {
      source: 'self' as const,
      // The middle of the chosen level
      position: CEFR_LEVELS.indexOf(rated) + 0.5,
      band: bandAtPosition(CEFR_LEVELS.indexOf(rated) + 0.5),
      sampleSize: 0,
      measuredAt: placement.createdAt,
    };
  return null;
}

export function buildProfile(evidence: ProfileEvidence) {
  const axes = PROFILE_AXES.map((key) => {
    const measured = measure(key, evidence);
    const targetBand = evidence.targets[key] ?? null;
    const targetPosition = targetBand === null ? null : positionOfBand(targetBand);
    return {
      key,
      source: measured?.source ?? null,
      position: measured?.position ?? null,
      level: measured ? levelAt(measured.position) : null,
      band: measured?.band ?? null,
      sampleSize: measured?.sampleSize ?? 0,
      measuredAt: measured?.measuredAt ?? null,
      targetBand,
      targetPosition,
      /** Levels still missing to the target, 0 once it is reached. */
      gap: measured && targetPosition !== null ? Math.max(0, targetPosition - measured.position) : null,
    };
  });
  const known = axes.filter((a) => a.position !== null);
  const need = (a: (typeof axes)[number]) => a.gap ?? -a.position!;
  const weakest = known
    .toSorted((a, b) => need(b) - need(a))
    .filter((a) => a.gap !== 0)
    // When everything is level there is no weakest skill to point at
    .filter((a) => known.some((other) => other.position! - a.position! >= 0.25) || (a.gap ?? 0) > 0)
    .slice(0, 2)
    .map((a) => a.key);
  return { axes, weakest };
}

export interface TypeAccuracy {
  skill: string;
  questionType: string;
  correct: number;
  total: number;
  accuracyPercent: number;
}

const MIN_TYPE_SAMPLE = 5;

/** Question types with enough answers to judge, weakest first. The rest are only counted. */
export function rankQuestionTypes(types: TypeAccuracy[]) {
  const judged = types.filter((t) => t.total >= MIN_TYPE_SAMPLE);
  return {
    questionTypes: judged.toSorted((a, b) => a.accuracyPercent - b.accuracyPercent || b.total - a.total),
    minimumAnswers: MIN_TYPE_SAMPLE,
    notEnoughAnswers: types.length - judged.length,
  };
}
