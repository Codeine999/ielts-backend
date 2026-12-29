import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { describeLevel, earnXp } from '../src/common/utils/level.util';
import { prismaService } from '../src/database/prisma.service';
import paper from '../prisma/data/listening/listening-1.json';

const app = createApp({ rateLimiter: new SlidingWindowRateLimiter() });
const stamp = Date.now();
const email = `level_${stamp}@bandwise.app`;
const slug = `listening-level-${stamp}`;
let dbConnected = false;
let token = '';

async function call(path: string, method = 'GET', body?: unknown) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(async () => {
  if (dbConnected) {
    await prismaService.test.deleteMany({ where: { slug } });
    await prismaService.user.deleteMany({ where: { email } });
  }
  await prismaService.onModuleDestroy();
});

describe('Level rules', () => {
  const paperOf = (skill: 'reading' | 'listening' | 'writing' | 'speaking', isFullPaper = true, parts = 4) => ({ skill, isFullPaper, parts });

  it('pays by what was done, less at higher levels', () => {
    expect(earnXp(0, [], paperOf('listening')).gained).toBe(100);
    expect(earnXp(0, [], paperOf('reading')).gained).toBe(50);
    expect(earnXp(0, [], paperOf('writing', false, 1)).gained).toBe(15);
    expect(earnXp(900, [], paperOf('listening')).gained).toBe(20); // level 10
    expect(earnXp(900, [], paperOf('speaking', false, 1)).gained).toBe(10);
    expect(earnXp(1400, [], paperOf('listening')).gained).toBe(10); // level 15
    expect(earnXp(1400, [], paperOf('listening', false, 1)).gained).toBe(5);
    expect(earnXp(1400, [], paperOf('listening', false, 3)).gained).toBe(10); // never above the whole paper
  });

  it('adds the full-test bonus once all four skills are done, then starts again', () => {
    let state: { xpHundredths: number; fullTestSkills: readonly string[] } = { xpHundredths: 0, fullTestSkills: [] };
    for (const skill of ['reading', 'listening', 'writing'] as const)
      state = earnXp(state.xpHundredths, state.fullTestSkills, paperOf(skill));
    expect(state).toMatchObject({ xpHundredths: 250, fullTestSkills: ['reading', 'listening', 'writing'] });
    state = earnXp(state.xpHundredths, state.fullTestSkills, paperOf('speaking'));
    expect(state).toMatchObject({ xpHundredths: 850, fullTestSkills: [] });
    expect(describeLevel(850)).toEqual({ level: 9, xp: 8.5, progress: 0.5, xpToNextLevel: 0.5 });
    expect(earnXp(1400, ['reading', 'listening', 'writing'], paperOf('speaking')).gained).toBe(260);
  });
});

describe('Scores and level on the profile', () => {
  it('keeps the best band per module, works out the overall and pays XP once per attempt', async () => {
    if (!dbConnected) return;
    const registered = await call('/api/auth/register', 'POST', {
      email, password: 'SecurePassword123!', firstName: 'Level', lastName: 'Up', phone: '+66800000000', country: 'Thailand',
    });
    token = registered.json.data.tokens.accessToken;
    await prismaService.user.update({ where: { email }, data: { role: 'admin' } });

    expect((await call('/api/admin/ielts/listening', 'POST', { ...paper, id: slug })).json.data.partsWithoutAudio).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect((await call('/api/admin/ielts/listening', 'POST', { ...paper, id: slug })).json.data.action).toBe('unchanged');
    expect((await call('/api/admin/ielts/reading', 'POST', { ...paper, id: slug })).status).toBe(409);
    const served = (await call(`/api/exam-content/listening/papers/${slug}`)).json.data;
    expect(served).toMatchObject({ durationSeconds: 1920, parts: [{ durationSeconds: 480 }, {}, {}, {}] });
    const listed = (await call('/api/tests/index.json?skill=listening')).json as any[];
    expect(listed.find((t) => t.id === slug)).toMatchObject({ durationSeconds: 1920, hasAudio: false });

    const profile = async () => (await call('/api/users/me')).json.data;
    expect(await profile()).toMatchObject({ level: { level: 1, xp: 0 }, scores: { academic: { overall: null } } });

    const key: Record<number, string> = {};
    for (const part of paper.parts)
      for (const section of part.sections) for (const q of section.questions) key[q.n] = [q.answer].flat()[0]!;
    const submit = async (answers: Record<number, string>, extra = {}) => {
      const started = await call('/api/ielts/listening/attempts', 'POST', { testId: slug, ...extra });
      const path = `/api/ielts/listening/attempts/${started.json.data.id}/submit`;
      const done = await call(path, 'POST', { answersMap: answers });
      await call(path, 'POST', { answersMap: answers });
      return done.json.data;
    };

    // The paper is sold for both modules, so the learner's own module decides.
    await call('/api/users/me', 'PATCH', { testModule: 'general_training' });
    expect((await submit(key)).bandScore).toBe(9);
    expect((await profile()).scores.general).toMatchObject({ listening: 9, overall: null });
    expect((await profile()).scores.academic.listening).toBeNull();
    expect((await profile()).level.xp).toBe(1);

    await submit({ 1: key[1]! });
    expect((await profile()).scores.general.listening).toBe(9); // a worse result does not replace it
    await submit(key, { partIndex: 0 });
    await submit({});
    expect((await profile()).level.xp).toBe(2.15); // two papers, one part, nothing for a blank one

    await prismaService.userProfile.updateMany({
      where: { user: { email } },
      data: { generalReadingBand: 6.5, generalWritingBand: 6, generalSpeakingBand: 7 },
    });
    // (6.5 + 9 + 6 + 7) / 4 = 7.125
    expect((await profile()).scores.general.overall).toBe(7);
  });
});
