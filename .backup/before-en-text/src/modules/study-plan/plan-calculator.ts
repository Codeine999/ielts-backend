import type { CefrLevel } from '../../generated/prisma/client';
import { CEFR_LEVELS, interpolate } from '../../common/utils/cefr.util';
import { addUtcCalendarDays, diffUtcCalendarDays, getIsoWeekday } from '../../common/utils/timezone.util';

export const PLAN_MONTHS = [1, 3, 6, 12] as const;

/**
 * Cumulative guided learning hours to reach each level: midpoints of the ranges Cambridge English
 * publishes (A1 90-100, A2 180-200, B1 350-400, B2 500-600, C1 700-800, C2 1,000-1,200).
 */
const LEVEL_HOURS: Record<CefrLevel, number> = { A1: 95, A2: 190, B1: 375, B2: 550, C1: 750, C2: 1100 };

/** Guided hours cover lessons only. We plan half as much again for practice on your own (our assumption). */
const SELF_STUDY_FACTOR = 1.5;

const BAND_POINTS: [band: number, hours: number][] = [
  [4, LEVEL_HOURS.B1],
  [5.5, LEVEL_HOURS.B2],
  [7, LEVEL_HOURS.C1],
  [8.5, LEVEL_HOURS.C2],
  [9, 1220],
];

const bandToHours = (band: number) => interpolate(BAND_POINTS, band);

/** Highest half band reached after this many guided hours, or null below band 4. */
function hoursToBand(hours: number) {
  if (hours < LEVEL_HOURS.B1) return null;
  const band = interpolate(BAND_POINTS.map(([b, h]) => [h, b] as const), hours);
  return Math.floor(band * 2 + 1e-6) / 2;
}

/** Position on the A1 (0) to C2 (5) scale, for drawing progress. */
const hoursToPosition = (hours: number) =>
  hours > LEVEL_HOURS.C2
    ? 5 + (hours - LEVEL_HOURS.C2) / 350
    : interpolate(CEFR_LEVELS.map((level, i) => [LEVEL_HOURS[level], i] as const), hours);

export const studyHoursNeeded = (level: CefrLevel, targetBand: number) =>
  Math.ceil(Math.max(0, bandToHours(targetBand) - LEVEL_HOURS[level]) * SELF_STUDY_FACTOR);

export const bandAfter = (level: CefrLevel, studyHours: number) =>
  hoursToBand(LEVEL_HOURS[level] + studyHours / SELF_STUDY_FACTOR);

export const positionAfter = (level: CefrLevel, studyHours: number) =>
  Math.round(hoursToPosition(LEVEL_HOURS[level] + studyHours / SELF_STUDY_FACTOR) * 1000) / 1000;

/** Last day of a plan that lasts whole calendar months (31 Jan + 1 month ends in February). */
export function planEnd(start: Date, months: number) {
  const target = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return addUtcCalendarDays(target, -1);
}

export function studyDates(start: Date, end: Date, weekdays: readonly number[]) {
  const dates: Date[] = [];
  for (let date = start; date <= end; date = addUtcCalendarDays(date, 1))
    if (weekdays.includes(getIsoWeekday(date))) dates.push(date);
  return dates;
}

export const PHASES = ['foundation', 'skills', 'technique', 'mock'] as const;
export type PlanPhase = (typeof PHASES)[number];

/** The lower the level, the more of the plan goes to grammar and vocabulary. */
const PHASE_SHARES: Record<CefrLevel, [number, number, number, number]> = {
  A1: [0.5, 0.25, 0.15, 0.1],
  A2: [0.5, 0.25, 0.15, 0.1],
  B1: [0.3, 0.35, 0.2, 0.15],
  B2: [0.15, 0.35, 0.3, 0.2],
  C1: [0.1, 0.25, 0.35, 0.3],
  C2: [0.1, 0.25, 0.35, 0.3],
};

export function planPhases(level: CefrLevel, start: Date, end: Date) {
  const days = diffUtcCalendarDays(end, start) + 1;
  let share = 0;
  let from = start;
  return PHASES.map((key, i) => {
    share += PHASE_SHARES[level][i]!;
    const endDate = i === PHASES.length - 1 ? end : addUtcCalendarDays(start, Math.round(days * share) - 1);
    const phase = { key, startDate: from, endDate };
    from = addUtcCalendarDays(endDate, 1);
    return phase;
  });
}

export type Verdict = 'comfortable' | 'on_track' | 'short';

export function verdictFor(hoursAvailable: number, hoursNeeded: number): Verdict {
  if (hoursAvailable >= hoursNeeded * 1.15) return 'comfortable';
  return hoursAvailable >= hoursNeeded * 0.95 ? 'on_track' : 'short';
}

/** Minutes per study day needed to fit the hours, rounded up to a quarter of an hour. */
export const minutesPerDay = (hoursNeeded: number, days: number) =>
  Math.max(30, Math.ceil((hoursNeeded * 60) / Math.max(1, days) / 15) * 15);
