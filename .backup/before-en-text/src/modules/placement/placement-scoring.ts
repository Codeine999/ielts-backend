import { CEFR_LEVELS, bandAtPosition, clampPosition, levelAt } from '../../common/utils/cefr.util';
import { PLACEMENT_AREAS, type PlacementArea, type PlacementItem } from './placement-content';

/**
 * Three-parameter logistic model with fixed parameters: an item's difficulty is its CEFR level
 * (A1 = 0 to C2 = 5), and a blind guess is right one time in four.
 * The level therefore depends on which items were right, not only on how many.
 * The parameters are our assumptions. Replace them once enough real results exist to calibrate.
 */
const SLOPE = 2;
const GUESS = 0.25;
const MIN_GUESS = 0.03;
/** Knowing about two thirds of a level's items counts as having reached the level. */
const MASTERY = 0.35;
/** How far one area is expected to sit from the overall result, in levels. */
const AREA_SPREAD = 1;

const GRID = Array.from({ length: 81 }, (_, i) => -1.5 + i * 0.1);

export interface ItemResponse {
  difficulty: number;
  correct: boolean;
}

/** Learners who skip what they do not know earn more trust in the answers they got right. */
export function guessRate(wrong: number, skipped: number) {
  return wrong + skipped === 0 ? GUESS : Math.max(MIN_GUESS, (GUESS * wrong) / (wrong + skipped));
}

/** Mean and standard deviation of the ability that best explains the responses. */
export function estimateAbility(
  responses: readonly ItemResponse[],
  guess: number,
  prior?: { mean: number; spread: number },
) {
  const logWeights = GRID.map((ability) => {
    const start = prior ? -0.5 * ((ability - prior.mean) / prior.spread) ** 2 : 0;
    return responses.reduce((sum, { difficulty, correct }) => {
      const p = guess + (1 - guess) / (1 + Math.exp(-SLOPE * (ability - difficulty)));
      return sum + Math.log(correct ? p : 1 - p);
    }, start);
  });
  const top = Math.max(...logWeights);
  const weights = logWeights.map((w) => Math.exp(w - top));
  const total = weights.reduce((a, b) => a + b, 0);
  const mean = GRID.reduce((sum, ability, i) => sum + ability * weights[i]!, 0) / total;
  const variance = GRID.reduce((sum, ability, i) => sum + (ability - mean) ** 2 * weights[i]!, 0) / total;
  return { mean, spread: Math.sqrt(variance) };
}

const toPosition = (ability: number) => Math.round(clampPosition(ability - MASTERY) * 1000) / 1000;

export type AreaResult = {
  position: number;
  correct: number;
  total: number;
};

export function scorePlacement(items: readonly PlacementItem[], answers: Readonly<Partial<Record<string, number>>>) {
  const responses = items.map((item) => ({
    area: item.area,
    difficulty: CEFR_LEVELS.indexOf(item.level),
    correct: answers[item.id] === item.answer,
    skipped: answers[item.id] === undefined,
  }));
  const skipped = responses.filter((r) => r.skipped).length;
  const correct = responses.filter((r) => r.correct).length;
  const guess = guessRate(responses.length - correct - skipped, skipped);
  const overall = estimateAbility(responses, guess);
  const areas = Object.fromEntries(
    PLACEMENT_AREAS.map((area) => {
      const own = responses.filter((r) => r.area === area);
      const { mean } = estimateAbility(own, guess, { mean: overall.mean, spread: AREA_SPREAD });
      return [area, { position: toPosition(mean), correct: own.filter((r) => r.correct).length, total: own.length }];
    }),
  ) as Record<PlacementArea, AreaResult>;
  const position = toPosition(overall.mean);
  return {
    position,
    level: levelAt(position),
    /** Levels the learner could plausibly be at, given how few items a short test has. */
    lowLevel: levelAt(toPosition(overall.mean - overall.spread)),
    highLevel: levelAt(toPosition(overall.mean + overall.spread)),
    estimatedBand: bandAtPosition(position),
    correct,
    total: responses.length,
    areas,
  };
}
