const DEFAULT_TIMEZONE = 'Asia/Bangkok';
const MS_PER_DAY = 86_400_000;

export function isValidTimezone(timezone: string): boolean {
  if (!timezone || typeof timezone !== 'string') return false;
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function resolveSafeTimezone(timezone?: string | null): string {
  if (timezone && isValidTimezone(timezone)) {
    return timezone;
  }
  return DEFAULT_TIMEZONE;
}

/**
 * Formats an instant (`now`) into `YYYY-MM-DD` in the user's IANA timezone.
 */
export function getDateStringInTimezone(now: Date = new Date(), timezone?: string | null): string {
  const safeTz = resolveSafeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error(`Failed to resolve calendar date for timezone "${safeTz}"`);
  }

  return `${year}-${month}-${day}`;
}

/**
 * Converts a `YYYY-MM-DD` date string into a UTC midnight `Date` object
 * matching PostgreSQL `DATE` / Prisma `@db.Date` semantics.
 */
export function parseStudyDateUtc(dateString: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw new Error(`Invalid YYYY-MM-DD date string: "${dateString}"`);
  }
  const date = new Date(`${dateString}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid calendar date: "${dateString}"`);
  }
  return date;
}

/**
 * Formats a Prisma `@db.Date` (`Date` at UTC midnight) back into `YYYY-MM-DD`.
 */
export function formatStudyDateUtc(studyDate: Date): string {
  return studyDate.toISOString().slice(0, 10);
}

/**
 * Adds `deltaDays` to a UTC midnight `@db.Date` without DST drift.
 */
export function addUtcCalendarDays(studyDateUtc: Date, deltaDays: number): Date {
  const normalizedUtcMidnight = Date.UTC(
    studyDateUtc.getUTCFullYear(),
    studyDateUtc.getUTCMonth(),
    studyDateUtc.getUTCDate() + deltaDays,
  );
  return new Date(normalizedUtcMidnight);
}

/**
 * Exact integer day difference (`later - earlier`) between two `@db.Date` values.
 */
export function diffUtcCalendarDays(laterDateUtc: Date, earlierDateUtc: Date): number {
  const laterMidnight = Date.UTC(
    laterDateUtc.getUTCFullYear(),
    laterDateUtc.getUTCMonth(),
    laterDateUtc.getUTCDate(),
  );
  const earlierMidnight = Date.UTC(
    earlierDateUtc.getUTCFullYear(),
    earlierDateUtc.getUTCMonth(),
    earlierDateUtc.getUTCDate(),
  );
  return Math.round((laterMidnight - earlierMidnight) / MS_PER_DAY);
}

/**
 * Returns ISO-8601 weekday for a `@db.Date` (`1` = Monday ... `7` = Sunday),
 * matching `StudyGoal.preferredStudyDays` (`[1, 2, 3, 4, 5]`).
 */
export function getIsoWeekday(studyDateUtc: Date): number {
  const utcDay = studyDateUtc.getUTCDay(); // 0 = Sunday, 1..6 = Mon..Sat
  return utcDay === 0 ? 7 : utcDay;
}

export interface UserStudyDateContext {
  timezone: string;
  todayStr: string;
  yesterdayStr: string;
  dayBeforeYesterdayStr: string;
  today: Date;
  yesterday: Date;
  dayBeforeYesterday: Date;
}

/**
 * Computes `today`, `yesterday`, and `dayBeforeYesterday` for a user's IANA timezone.
 */
export function getStudyDateContext(
  timezone?: string | null,
  now: Date = new Date(),
): UserStudyDateContext {
  const safeTimezone = resolveSafeTimezone(timezone);
  const todayStr = getDateStringInTimezone(now, safeTimezone);
  const today = parseStudyDateUtc(todayStr);
  const yesterday = addUtcCalendarDays(today, -1);
  const dayBeforeYesterday = addUtcCalendarDays(today, -2);

  return {
    timezone: safeTimezone,
    todayStr,
    yesterdayStr: formatStudyDateUtc(yesterday),
    dayBeforeYesterdayStr: formatStudyDateUtc(dayBeforeYesterday),
    today,
    yesterday,
    dayBeforeYesterday,
  };
}
