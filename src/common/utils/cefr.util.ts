import type { CefrLevel } from '../../generated/prisma/client';

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const satisfies readonly CefrLevel[];

/** Lowest IELTS band of each level in the published comparison. IELTS does not map A1 and A2. */
const LEVEL_BAND: Record<CefrLevel, number | null> = { A1: null, A2: null, B1: 4, B2: 5.5, C1: 7, C2: 8.5 };

export const startBand = (level: CefrLevel) => LEVEL_BAND[level];

export type Points = readonly (readonly [x: number, y: number])[];

/** Straight lines between the points, flat outside them. */
export function interpolate(points: Points, x: number) {
  if (x <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points.at(-1)![1];
}

/**
 * Position is one scale for every skill: 0 is the start of A1, 5 the start of C2, 6 the end of C2.
 * Bands below 4 have no CEFR level, so that part of the line is for drawing only.
 */
const BAND_BY_POSITION: Points = [[0, 0], [2, 4], [3, 5.5], [4, 7], [5, 8.5], [6, 9]];

export const clampPosition = (position: number) => Math.min(6, Math.max(0, position));

export const levelAt = (position: number): CefrLevel =>
  CEFR_LEVELS[Math.min(CEFR_LEVELS.length - 1, Math.floor(clampPosition(position)))]!;

export const positionOfBand = (band: number) =>
  interpolate(BAND_BY_POSITION.map(([position, b]) => [b, position] as const), band);

/** Highest half band reached at this position, or null below B1. */
export function bandAtPosition(position: number) {
  if (position < 2) return null;
  return Math.floor(interpolate(BAND_BY_POSITION, position) * 2 + 1e-6) / 2;
}
