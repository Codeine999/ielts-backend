import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.module';
import { liveStreak, streakAfterVisit } from '../src/common/utils/study-stats.util';
import { addUtcCalendarDays, getStudyDateContext } from '../src/common/utils/timezone.util';
import { prismaService } from '../src/database/prisma.service';

let dbConnected = false;
const app = createApp({
  rateLimiter: { consume: () => ({ allowed: true, remaining: 1, retryAfterSeconds: 0 }) } as any,
});

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(() => prismaService.onModuleDestroy());

async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

async function newUser() {
  const { json } = await send('POST', '/api/auth/register', {
    email: `stats-${randomUUID()}@example.com`,
    password: 'Password123!',
    firstName: 'Stats',
    lastName: 'User',
    phone: '0800000000',
    country: 'TH',
    targetBand: 7,
  });
  return { id: json.data.user.id as string, headers: { authorization: `Bearer ${json.data.tokens.accessToken}` } };
}

const today = () => getStudyDateContext('Asia/Bangkok').today;
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);

describe('Streak', () => {
  it('keeps the best run after a missed day', () => {
    let state = { currentStreak: 0, longestStreak: 0, lastStudyDate: null as Date | null };
    const visit = (day: number) => {
      state = streakAfterVisit(state, new Date(Date.UTC(2026, 0, day)));
      return [state.longestStreak, state.currentStreak];
    };
    for (let day = 1; day <= 7; day++) expect(visit(day)).toEqual([day, day]);
    expect(visit(7)).toEqual([7, 7]); // twice on one day
    expect(visit(9)).toEqual([7, 1]); // day 8 missed: still shows 7
    for (let day = 10; day <= 15; day++) visit(day);
    expect(visit(16)).toEqual([8, 8]); // passes the old record
    expect(liveStreak(state, new Date(Date.UTC(2026, 0, 18)))).toBe(0);
  });

  it('counts one visit per day through check-in', async () => {
    if (!dbConnected) return;
    const user = await newUser();
    const checkIn = async () => (await send('POST', '/api/users/me/check-in', undefined, user.headers)).json.data;
    const lastVisit = (daysAgo: number) =>
      prismaService.userProfile.update({
        where: { userId: user.id },
        data: { lastStudyDate: addUtcCalendarDays(today(), -daysAgo) },
      });

    expect(await checkIn()).toMatchObject({ streakDays: 1, currentStreakDays: 1 });
    expect(await checkIn()).toMatchObject({ streakDays: 1, currentStreakDays: 1 });
    await lastVisit(1);
    expect(await checkIn()).toMatchObject({ streakDays: 2, currentStreakDays: 2 });
    await lastVisit(3);
    const stats = (await send('GET', '/api/users/me/stats', undefined, user.headers)).json.data;
    expect(stats).toMatchObject({ streakDays: 2, currentStreakDays: 0 });
    expect(await checkIn()).toMatchObject({ streakDays: 2, currentStreakDays: 1 });
  });
});

describe('Practice time', () => {
  it('counts start to submit without the pauses', async () => {
    if (!dbConnected) return;
    const user = await newUser();
    const attempt = (await send('POST', '/api/attempts', { testId: 'full-1' }, user.headers)).json.data;
    const set = (data: { startedAt?: Date; pausedAt?: Date }) =>
      prismaService.testAttempt.update({ where: { id: attempt.id }, data });

    // Entered 600 seconds ago, of which 200 were paused
    await set({ startedAt: ago(600) });
    expect((await send('POST', `/api/attempts/${attempt.id}/pause`, undefined, user.headers)).status).toBe(200);
    await set({ pausedAt: ago(200) });
    const resumed = await send('POST', `/api/attempts/${attempt.id}/resume`, undefined, user.headers);
    expect(resumed.json.data.pausedSeconds).toBeGreaterThanOrEqual(200);
    await send('POST', `/api/attempts/${attempt.id}/submit`, { timeSpentSeconds: 5 }, user.headers);

    const stats = (await send('GET', '/api/users/me/stats', undefined, user.headers)).json.data;
    expect(stats.totalPracticeSeconds).toBeGreaterThanOrEqual(399);
    expect(stats.totalPracticeSeconds).toBeLessThanOrEqual(405);
    expect((await send('POST', `/api/attempts/${attempt.id}/pause`, undefined, user.headers)).status).toBe(400);
  });

  it('never counts more than the time the paper allows', async () => {
    if (!dbConnected) return;
    const user = await newUser();
    const attempt = (await send('POST', '/api/attempts', { testId: 'full-1' }, user.headers)).json.data;
    await prismaService.testAttempt.update({ where: { id: attempt.id }, data: { startedAt: ago(86_400) } });
    await send('POST', `/api/attempts/${attempt.id}/submit`, {}, user.headers);
    const stats = (await send('GET', '/api/users/me/stats', undefined, user.headers)).json.data;
    expect(stats.totalPracticeSeconds).toBe(attempt.remainingSeconds);
  });
});

describe('Days left', () => {
  it('counts from today to the date on the active goal', async () => {
    if (!dbConnected) return;
    const user = await newUser();
    const stats = async () => (await send('GET', '/api/users/me/stats', undefined, user.headers)).json.data;
    expect(await stats()).toMatchObject({ daysLeft: null, targetDate: null });
    await prismaService.studyGoal.updateMany({
      where: { userId: user.id },
      data: { examDate: addUtcCalendarDays(today(), 20) },
    });
    expect((await stats()).daysLeft).toBe(20);
  });
});
