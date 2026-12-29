import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { prismaService } from '../src/database/prisma.service';

const app = createApp({ rateLimiter: new SlidingWindowRateLimiter() });
let dbConnected = false;
let guestSessionId = '';
let token = '';

async function call(path: string, method = 'GET', body?: unknown) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { 'X-Guest-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(async () => {
  if (guestSessionId) await prismaService.guestSession.delete({ where: { id: guestSessionId } });
  await prismaService.onModuleDestroy();
});

describe('/api/ielts/<skill>/attempts', () => {
  it('runs an exam of its own skill and hides the others', async () => {
    if (!dbConnected) return;
    const { guestSession } = (await call('/api/auth/guest', 'POST', {})).json.data;
    token = guestSession.guestToken;
    guestSessionId = guestSession.id;
    const listening = '/api/ielts/listening/attempts';

    expect((await call(listening, 'POST', { testId: 'gt-writing-mock-1' })).status).toBe(404);
    expect(await prismaService.testAttempt.count({ where: { guestSessionId } })).toBe(0);

    const started = await call(listening, 'POST', { testId: 'listening-1' });
    expect(started.status).toBe(201);
    const { id, sections, timeline, elapsedSeconds } = started.json.data;
    expect(elapsedSeconds).toBeLessThan(5);
    expect(timeline.map((p: any) => p.startsAtSeconds)).toEqual(
      sections.map((_: any, i: number) => sections.slice(0, i).reduce((sum: number, s: any) => sum + s.durationSeconds, 0)),
    );

    for (const [path, method] of [['', 'GET'], ['/pause', 'POST'], ['', 'DELETE']] as const)
      expect((await call(`/api/ielts/reading/attempts/${id}${path}`, method)).status).toBe(404);

    expect((await call(`${listening}/${id}/pause`, 'POST')).status).toBe(200);
    expect((await call(`${listening}/${id}/resume`, 'POST')).status).toBe(200);
    const saved = await call(`${listening}/${id}`, 'PATCH', { answersMap: { '1': 'Whitlock' } });
    expect(saved.json.data.answeredCount).toBe(1);
    expect(saved.json.data.timeline).toHaveLength(4);
    const done = await call(`${listening}/${id}/submit`, 'POST', {});
    expect(done.json.data.status).toBe('graded');
    expect(done.json.data.timeline).toBeUndefined();

    expect((await call(listening)).json.data.items.map((a: any) => a.id)).toEqual([id]);
    expect((await call('/api/ielts/reading/attempts')).json.data.items).toEqual([]);

    const writing = '/api/ielts/writing/attempts';
    const essay = await call(writing, 'POST', { testId: 'gt-writing-mock-1' });
    const section = essay.json.data.sections[0].id;
    const draft = await call(`${writing}/${essay.json.data.id}`, 'PATCH', {
      essays: [{ sectionId: section, essayText: 'Dear Sir, I am writing about my course.' }],
    });
    expect(draft.json.data.answeredCount).toBe(1);
    expect((await call(`${writing}/${essay.json.data.id}`, 'DELETE')).status).toBe(200);

    const handIn = { testId: 'gt-writing-mock-1', essays: [{ sectionNumber: 1, essayText: 'Dear Sir.' }], timeSpentSeconds: 90 };
    const oneShot = await call(`${writing}/submit`, 'POST', handIn);
    expect(oneShot.status).toBe(201);
    expect(oneShot.json.data.status).toBe('submitted');
    const row = await prismaService.testAttempt.findUniqueOrThrow({ where: { id: oneShot.json.data.id } });
    expect(row.activeSeconds).toBe(90);
    // A test or an attempt of another skill is refused before anything is handed in.
    expect((await call(`${listening}/submit`, 'POST', handIn)).status).toBe(404);
    const open = (await call(listening, 'POST', { testId: 'listening-1' })).json.data.id;
    expect((await call(`${writing}/submit`, 'POST', { ...handIn, id: open })).status).toBe(404);
    expect((await call(`${listening}/${open}`)).json.data.status).toBe('in_progress');
  });
});
