import { afterAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.module';
import { prismaService } from '../src/database/prisma.service';
import { addUtcCalendarDays, formatStudyDateUtc, getStudyDateContext } from '../src/common/utils/timezone.util';
import { bandAfter, planEnd, planPhases, studyHoursNeeded, verdictFor } from '../src/modules/study-plan/plan-calculator';
import { generatePlan, type CatalogTest, type PlanInput } from '../src/modules/study-plan/plan-generator';

const date = (s: string) => new Date(`${s}T00:00:00.000Z`);
const tests: CatalogTest[] = Array.from({ length: 9 }, (_, i) => ({
  id: `t${i + 1}`,
  slug: `full-${i + 1}`,
  title: `Test ${i + 1}`,
  module: 'general_training',
  sections: [1, 2, 3].map((n) => ({ id: `t${i + 1}s${n}`, title: `Section ${n}`, sectionNumber: n })),
}));
const input: PlanInput = {
  startLevel: 'B1',
  targetBand: 6.5,
  testModule: 'general_training',
  dailyMinutes: 120,
  studyDays: [1, 2, 3, 4, 5, 6],
  focusSkills: ['writing'],
};
const range = { start: date('2026-12-25'), end: date('2027-06-24') };

describe('Study plan calculation', () => {
  it('turns level and target into hours, and hours back into a band', () => {
    expect(studyHoursNeeded('B1', 4)).toBe(0);
    expect(studyHoursNeeded('B1', 6.5)).toBe(463);
    expect(bandAfter('B1', 463)).toBe(6.5);
    expect(bandAfter('B1', 0)).toBe(4);
    expect(bandAfter('A1', 10)).toBeNull();
    expect(bandAfter('C2', 5000)).toBe(9);
    expect([verdictFor(600, 463), verdictFor(463, 463), verdictFor(200, 463)]).toEqual([
      'comfortable',
      'on_track',
      'short',
    ]);
  });

  it('ends on the calendar month, and phases cover every day once', () => {
    expect(formatStudyDateUtc(planEnd(date('2027-01-31'), 1))).toBe('2027-02-27');
    expect(formatStudyDateUtc(planEnd(date('2026-12-25'), 12))).toBe('2027-12-24');
    for (const months of [1, 3, 6, 12]) {
      const phases = planPhases('A1', range.start, planEnd(range.start, months));
      expect(phases[0]!.startDate).toEqual(range.start);
      expect(phases[3]!.endDate).toEqual(planEnd(range.start, months));
      phases.slice(1).forEach((p, i) => expect(p.startDate).toEqual(addUtcCalendarDays(phases[i]!.endDate, 1)));
    }
  });
});

describe('Study plan generator', () => {
  it('fills exactly the chosen minutes on every study day, for any setting', () => {
    for (const dailyMinutes of [30, 45, 60, 90, 120, 180, 300, 480])
      for (const studyDays of [[7], [1, 3, 5], [1, 2, 3, 4, 5, 6, 7]]) {
        const tasks = generatePlan({ ...input, dailyMinutes, studyDays }, range, tests);
        const perDay = Map.groupBy(tasks, (t) => t.scheduledDate.getTime());
        for (const day of perDay.values()) {
          expect(day.reduce((sum, t) => sum + t.estimatedMinutes, 0)).toBe(dailyMinutes);
          expect(Math.min(...day.map((t) => t.estimatedMinutes))).toBeGreaterThanOrEqual(10);
        }
        expect([...perDay.keys()].every((d) => studyDays.includes(new Date(d).getUTCDay() || 7))).toBe(true);
      }
  });

  it('gives the focus skill more time, keeps mock tests unseen and leaves full tests to the last phases', () => {
    const tasks = generatePlan(input, range, tests);
    const minutes = (skill: string) =>
      tasks.filter((t) => t.skill === skill).reduce((sum, t) => sum + t.estimatedMinutes, 0);
    expect(minutes('writing')).toBeGreaterThan(minutes('speaking'));
    const mocks = tasks.filter((t) => t.taskType === 'mock_test');
    expect(mocks.length).toBeGreaterThan(4);
    expect(mocks.every((t) => t.phase === 'technique' || t.phase === 'mock')).toBe(true);
    const mockTests = new Set(mocks.map((t) => t.targetTestId).filter(Boolean));
    expect(tasks.some((t) => t.targetSectionId && mockTests.has(t.targetTestId))).toBe(false);
  });

  it('works without any test in the bank and does not repeat finished lessons', () => {
    expect(generatePlan(input, range, []).length).toBeGreaterThan(100);
    const first = generatePlan(input, range, tests).find((t) => t.contentKey.startsWith('grammar:'))!;
    const again = generatePlan(input, { ...range, from: date('2027-01-10') }, tests, new Set([first.contentKey]));
    expect(again[0]!.scheduledDate >= date('2027-01-10')).toBe(true);
    expect(again.find((t) => t.contentKey.startsWith('grammar:'))!.contentKey).not.toBe(first.contentKey);
  });
});

describe('Study plan API', () => {
  const app = createApp();
  const email = `plan_${randomUUID()}@example.com`;
  let token = '';
  const send = async (method: string, path: string, body?: unknown): Promise<any> => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, ...((await res.json()) as object) };
  };
  const body = { ...input, months: 3 };
  afterAll(() => prismaService.user.deleteMany({ where: { email } }));

  it('previews without an account and rejects bad input', async () => {
    const { data } = await send('POST', '/api/study-plan/plan/preview', body);
    expect(data).toMatchObject({ hoursNeeded: 463, verdict: 'short', startBand: 4 });
    expect(data.options.map((o: any) => o.months)).toEqual([1, 3, 6, 12]);
    expect(data.firstWeek.length).toBeGreaterThan(5);
    expect((await send('POST', '/api/study-plan/plan/preview', { ...body, months: 2 })).status).toBeGreaterThanOrEqual(400);
    expect((await send('GET', '/api/study-plan/plan')).status).toBe(401);
  });

  it('stores every day on the account, tracks progress and replans after missed days', async () => {
    const registered = await send('POST', '/api/auth/register', {
      email, password: 'password-123', firstName: 'Plan', lastName: 'Test', phone: '0800000000', country: 'Thailand',
    });
    token = registered.data.tokens.accessToken;
    const userId = registered.data.user.id;
    expect((await send('GET', '/api/study-plan/plan')).data).toBeNull();

    const everyDay = { ...body, studyDays: [1, 2, 3, 4, 5, 6, 7] };
    const { status, data: plan } = await send('POST', '/api/study-plan/plan', everyDay);
    expect(status).toBe(201);
    expect(plan).toMatchObject({ targetBand: 6.5, tasksDone: 0, streak: 0, overdue: 0 });
    const last = await prismaService.studyPlanTask.findFirst({ where: { userId }, orderBy: { scheduledDate: 'desc' } });
    expect(formatStudyDateUtc(last!.scheduledDate)).toBe(plan.endDate);

    const day = `from=${plan.today}&to=${plan.today}`;
    const todays = (await send('GET', `/api/study-plan/tasks?${day}`)).data;
    expect(todays.reduce((sum: number, t: any) => sum + t.estimatedMinutes, 0)).toBe(120);
    await send('PATCH', `/api/study-plan/tasks/${todays[0].id}`, { status: 'completed' });
    expect((await send('GET', '/api/study-plan/plan')).data).toMatchObject({ tasksDone: 1, streak: 1 });

    // Pretend the plan began a week ago and the days since were missed.
    const { today } = getStudyDateContext('Asia/Bangkok');
    await prismaService.studyGoal.updateMany({ where: { userId, isActive: true }, data: { startDate: addUtcCalendarDays(today, -7) } });
    const missed = await prismaService.studyPlanTask.findFirstOrThrow({ where: { userId, scheduledDate: addUtcCalendarDays(today, 1) } });
    await prismaService.studyPlanTask.update({ where: { id: missed.id }, data: { scheduledDate: addUtcCalendarDays(today, -2) } });
    expect((await send('GET', '/api/study-plan/plan')).data.overdue).toBe(1);

    const { data: replanned } = await send('POST', '/api/study-plan/plan/replan');
    expect(replanned).toMatchObject({ overdue: 0, tasksDone: 1, endDate: plan.endDate });
    const kept = (await send('GET', `/api/study-plan/tasks?${day}`)).data;
    expect(kept.map((t: any) => t.id)).toEqual(todays.map((t: any) => t.id));

    await send('PATCH', `/api/study-plan/tasks/${todays[0].id}`, { status: 'pending' });
    expect((await send('GET', '/api/study-plan/plan')).data).toMatchObject({ tasksDone: 0, streak: 0 });
    // A new plan replaces the old one instead of adding to it.
    await send('POST', '/api/study-plan/plan', { ...everyDay, dailyMinutes: 60 });
    const replaced = (await send('GET', `/api/study-plan/tasks?${day}`)).data;
    expect(replaced.reduce((sum: number, t: any) => sum + t.estimatedMinutes, 0)).toBe(60);
  });

  it('ticks the section task when that section is submitted, and nothing else', async () => {
    const user = await prismaService.user.findUniqueOrThrow({ where: { email } });
    const test = await prismaService.test.findFirstOrThrow({ where: { slug: 'full-1' }, include: { sections: { orderBy: { sectionNumber: 'asc' } } } });
    const { today } = getStudyDateContext('Asia/Bangkok');
    await prismaService.studyPlanTask.deleteMany({ where: { userId: user.id } });
    const make = (title: string, section: string | null) =>
      prismaService.studyPlanTask.create({
        data: { userId: user.id, title, scheduledDate: today, taskType: 'single_section', skill: 'reading', targetTestId: section === '' ? null : test.id, targetSectionId: section || null },
      });
    const [one, two, whole, other] = [
      await make('s1', test.sections[0]!.id), await make('s2', test.sections[1]!.id), await make('whole', null), await make('other', ''),
    ];
    await send('POST', '/api/tests/full-1/submit', { selectedParts: [1], answersMap: {} });
    const rows = await prismaService.studyPlanTask.findMany({ where: { userId: user.id, status: 'completed' } });
    expect(rows.map((r) => r.id)).toEqual([two!.id]);
    expect([one, whole, other].length).toBe(3);
  });
});
