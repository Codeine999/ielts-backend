import { diffUtcCalendarDays } from './timezone.util';

interface StreakState {
  currentStreak: number;
  longestStreak: number;
  lastStudyDate: Date | null;
}

/** Days in a row: a visit the next day adds one, a missed day starts again at 1. */
export function streakAfterVisit(state: StreakState, today: Date) {
  const gap = state.lastStudyDate ? diffUtcCalendarDays(today, state.lastStudyDate) : null;
  // gap <= 0: already counted today (or the learner moved to an earlier time zone)
  const currentStreak =
    gap === null || gap > 1 ? 1 : gap === 1 ? state.currentStreak + 1 : Math.max(1, state.currentStreak);
  return {
    currentStreak,
    longestStreak: Math.max(state.longestStreak, currentStreak),
    lastStudyDate: gap !== null && gap < 0 ? state.lastStudyDate! : today,
  };
}

/** The stored streak is only still running if the last visit was today or yesterday. */
export function liveStreak(state: { currentStreak: number; lastStudyDate: Date | null }, today: Date) {
  return state.lastStudyDate && diffUtcCalendarDays(today, state.lastStudyDate) <= 1 ? state.currentStreak : 0;
}

export const secondsBetween = (from: Date, to: Date) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));

/** Time from entering the room until `now`, without the pauses. */
export function activeSeconds(
  attempt: { startedAt: Date; pausedAt: Date | null; pausedSeconds: number },
  now: Date,
) {
  const paused = attempt.pausedSeconds + (attempt.pausedAt ? secondsBetween(attempt.pausedAt, now) : 0);
  return Math.max(0, secondsBetween(attempt.startedAt, now) - paused);
}

/** The time the paper allows for the sections being taken. */
export function timeLimitSeconds(
  test: { durationSeconds: number; sections: unknown[] },
  taken: { durationSeconds: number | null }[],
) {
  return taken.length === test.sections.length
    ? test.durationSeconds
    : taken.reduce((sum, s) => sum + (s.durationSeconds ?? 1200), 0);
}
