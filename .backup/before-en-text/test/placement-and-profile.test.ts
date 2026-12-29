import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { bandAtPosition, CEFR_LEVELS, levelAt, positionOfBand } from '../src/common/utils/cefr.util';
import { prismaService } from '../src/database/prisma.service';
import { PLACEMENT_AREAS, PLACEMENT_ITEMS, PLACEMENT_TEXTS } from '../src/modules/placement/placement-content';
import { scorePlacement } from '../src/modules/placement/placement-scoring';
import { buildProfile, rankQuestionTypes, type ProfileEvidence } from '../src/modules/skill-profile/skill-profile.calculator';

let dbConnected = false;
const app = createApp({ rateLimiter: new SlidingWindowRateLimiter() });
beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(() => prismaService.onModuleDestroy());

const difficulty = (level: string) => CEFR_LEVELS.indexOf(level as 'A1');
/** Right on every item up to this level, nothing chosen above it. */
const knowsUpTo = (max: number) =>
  Object.fromEntries(PLACEMENT_ITEMS.filter((i) => difficulty(i.level) <= max).map((i) => [i.id, i.answer]));

describe('CEFR scale', () => {
  it('converts bands and positions both ways', () => {
    for (let band = 4; band <= 9; band += 0.5) expect(bandAtPosition(positionOfBand(band))).toBe(band);
    expect([bandAtPosition(1.9), levelAt(-3), levelAt(2), levelAt(6)]).toEqual([null, 'A1', 'B1', 'C2']);
  });
});

describe('Placement scoring', () => {
  it('has well-formed items', () => {
    expect(new Set(PLACEMENT_ITEMS.map((i) => i.id)).size).toBe(30);
    for (const area of PLACEMENT_AREAS)
      expect(PLACEMENT_ITEMS.filter((i) => i.area === area).map((i) => i.level)).toEqual([
        'A1', 'A2', 'A2', 'B1', 'B1', 'B2', 'B2', 'C1', 'C1', 'C2',
      ]);
    for (const item of PLACEMENT_ITEMS) {
      expect(new Set(item.options).size).toBe(4);
      expect(item.options[item.answer]).toBeDefined();
      if (item.text) expect(PLACEMENT_TEXTS[item.text]).toBeDefined();
    }
  });

  it('finds the level a learner has mastered', () => {
    expect(CEFR_LEVELS.map((_, i) => scorePlacement(PLACEMENT_ITEMS, knowsUpTo(i)).level)).toEqual([...CEFR_LEVELS]);
    expect(scorePlacement(PLACEMENT_ITEMS, {})).toMatchObject({ level: 'A1', estimatedBand: null, correct: 0, total: 30 });
  });

  it('is not fooled by choosing the same option everywhere', () => {
    for (const option of [0, 1, 2, 3]) {
      const answers = Object.fromEntries(PLACEMENT_ITEMS.map((i) => [i.id, option]));
      expect(difficulty(scorePlacement(PLACEMENT_ITEMS, answers).level)).toBeLessThanOrEqual(1);
    }
  });

  it('separates the areas', () => {
    const answers = Object.fromEntries(
      PLACEMENT_ITEMS.filter((i) => i.area !== 'grammar' || difficulty(i.level) <= 1).map((i) => [i.id, i.answer]),
    );
    const { areas } = scorePlacement(PLACEMENT_ITEMS, answers);
    expect(areas.grammar.position).toBeLessThan(areas.vocabulary.position - 1);
  });
});

describe('Skill profile', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day));
  const attempt = (band: number, day: number, answeredCount = 40) => ({
    skill: 'reading' as const, band, totalQuestions: 40, answeredCount, submittedAt: at(day),
  });
  const placement: ProfileEvidence['placement'] = {
    createdAt: at(1).toISOString(),
    areas: { grammar: { position: 1.5, total: 10 }, vocabulary: { position: 3.2, total: 10 }, reading: { position: 2, total: 10 } },
    selfAssessment: { listening: 'B2' },
  };

  it('prefers recent exams, then the placement test, then self-rating, and leaves the rest empty', () => {
    const { axes } = buildProfile({
      attempts: [attempt(4, 1), attempt(6, 2), attempt(6.5, 3), attempt(7, 4), attempt(0, 5, 3)],
      placement,
      targets: {},
    });
    const axis = Object.fromEntries(axes.map((a) => [a.key, a]));
    expect(axis.reading).toMatchObject({ source: 'attempts', band: 6.5, sampleSize: 3 });
    expect(axis.grammar).toMatchObject({ source: 'placement', level: 'A2', band: null });
    expect(axis.listening).toMatchObject({ source: 'self', level: 'B2' });
    expect(axis.writing).toMatchObject({ source: null, position: null, level: null, gap: null });
  });

  it('points at the largest gap to the target, and at nothing when all skills are level or done', () => {
    const targets = { reading: 6, listening: 6, grammar: 6, vocabulary: 6 };
    expect(buildProfile({ attempts: [], placement, targets }).weakest).toEqual(['grammar', 'reading']);
    expect(buildProfile({ attempts: [attempt(9, 1)], placement: null, targets }).weakest).toEqual([]);
    expect(buildProfile({ attempts: [attempt(5, 1)], placement: null, targets: {} }).weakest).toEqual([]);
  });

  it('judges a question type only with enough answers', () => {
    const type = (questionType: string, correct: number, total: number) => ({
      skill: 'reading', questionType, correct, total, accuracyPercent: (correct / total) * 100,
    });
    const ranked = rankQuestionTypes([type('a', 4, 5), type('b', 0, 2), type('c', 1, 10)]);
    expect(ranked.questionTypes.map((t) => t.questionType)).toEqual(['c', 'a']);
    expect(ranked.notEnoughAnswers).toBe(1);
  });
});

describe('Placement and profile API', () => {
  it('scores a guest, never leaks answers, fills the hexagon and moves to the account on sign-up', async () => {
    if (!dbConnected) return;
    const call = async (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) => {
      const res = await app.handle(
        new Request(`http://localhost${path}`, {
          method,
          headers: { 'content-type': 'application/json', ...headers },
          body: body ? JSON.stringify(body) : undefined,
        }),
      );
      return { status: res.status, ...((await res.json()) as { data: any; error?: { code: string } }) };
    };
    const email = `placement-${crypto.randomUUID()}@example.com`;
    let guestId: string | undefined;
    try {
      const paper = await call('GET', '/api/placement/test');
      expect(paper.data.items).toHaveLength(30);
      expect(Object.keys(paper.data.items[0]).sort()).toEqual(['area', 'id', 'options', 'prompt']);
      expect((await call('POST', '/api/placement/attempts', {}, { version: 1, answers: {} })).status).toBe(401);

      const { id, guestToken } = (await call('POST', '/api/auth/guest', {}, {})).data.guestSession;
      guestId = id;
      const guest = { 'x-guest-token': guestToken };
      expect((await call('GET', '/api/placement/attempts/latest', guest)).data).toBeNull();
      const send = (body: object) =>
        call('POST', '/api/placement/attempts', guest, { version: 1, answers: knowsUpTo(2), ...body });
      expect((await send({ version: 99 })).error?.code).toBe('PLACEMENT_OUTDATED');
      expect((await send({ answers: { nope: 1 } })).status).toBeGreaterThanOrEqual(400);
      expect((await send({ answers: { g1: 9 } })).status).toBeGreaterThanOrEqual(400);

      const saved = await send({ selfAssessment: { listening: 'B1' } });
      expect(saved).toMatchObject({ status: 201, data: { level: 'B1', correct: 15, total: 30, selfAssessment: { listening: 'B1' } } });
      expect(saved.data.review.find((r: any) => r.id === 'g10')).toMatchObject({ chosen: null, answer: 2 });

      const profile = (await call('GET', '/api/skill-profile', guest)).data;
      expect(profile.axes.map((a: any) => a.source)).toEqual(['placement', 'self', null, null, 'placement', 'placement']);

      const { tokens } = (
        await call('POST', '/api/auth/register', guest, {
          email, password: 'password-123', firstName: 'Place', lastName: 'Ment', phone: '0800000000', country: 'TH',
        })
      ).data;
      const user = { authorization: `Bearer ${tokens.accessToken}` };
      expect((await call('GET', '/api/placement/attempts/latest', user)).data.id).toBe(saved.data.id);
      await call('POST', '/api/study-plan/plan', user, {
        startLevel: 'B1', targetBand: 7, testModule: 'academic', months: 1, dailyMinutes: 60, studyDays: [1],
      });
      const withTarget = (await call('GET', '/api/skill-profile', user)).data;
      expect(withTarget.targetBand).toBe(7);
      expect(withTarget.axes.every((a: any) => a.targetPosition === 4)).toBe(true);
      expect(withTarget.weakest).toHaveLength(2);
    } finally {
      await prismaService.user.deleteMany({ where: { email } });
      if (guestId) await prismaService.guestSession.deleteMany({ where: { id: guestId } });
    }
  });
});
