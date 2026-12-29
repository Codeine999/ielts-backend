import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { prismaService } from '../src/database/prisma.service';
import { LlmException } from '../src/infra/llm';
import { createAiProviders } from '../src/lib/ai/ai-providers';

let dbConnected = false;
const graded: number[] = [];
let lastTask: unknown;
let duringGrading: (() => Promise<unknown>) | null = null;

const scores = (band: number) => ({
  wordCount: 3,
  bandScore: band,
  rubricScores: {
    taskAchievementOrResponse: band,
    coherenceAndCohesion: band,
    lexicalResource: band,
    grammaticalRangeAndAccuracy: band,
  },
  model: 'fake-llm',
});

/** A grader that records what it was asked to grade: Task 1 gets 6, Task 2 gets 7.5. */
const mock = createAiProviders(null);
const app = createApp({
  rateLimiter: { consume: () => ({ allowed: true, remaining: 1, retryAfterSeconds: 0 }) } as any,
  ai: createAiProviders(null, {
    gradeWriting: async (input) => {
      graded.push(input.sectionNumber);
      lastTask = input.task;
      await duringGrading?.();
      const real = await mock.gradeWriting(input);
      return { ...real, ...scores(input.sectionNumber === 1 ? 6 : 7.5) };
    },
  }),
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

async function signUp() {
  const { json } = await send('POST', '/api/auth/register', {
    email: `writing-${crypto.randomUUID()}@example.com`,
    password: 'password123',
    firstName: 'Test',
    lastName: 'Writer',
    phone: '0800000000',
    country: 'Thailand',
  });
  return { authorization: `Bearer ${json.data.tokens.accessToken}` };
}

async function asGuest() {
  const guest = await send('POST', '/api/auth/guest', {});
  return { 'x-guest-token': guest.json.data.guestSession.guestToken as string };
}

async function start(as: () => Promise<Record<string, string>> = signUp) {
  const headers = await as();
  const attempt = (await send('POST', '/api/attempts', { testId: 'gt-writing-mock-1' }, headers)).json.data;
  const [task1, task2] = attempt.sections.map((s: any) => s.id as string);
  return {
    task1,
    task2,
    credits: async () => (await send('GET', '/api/users/me', undefined, headers)).json.data.profile.aiCreditsBalance,
    get: async () => (await send('GET', `/api/attempts/${attempt.id}`, undefined, headers)).json.data,
    save: (sectionId: string, essayText: string) =>
      send('PATCH', `/api/attempts/${attempt.id}`, { essays: [{ sectionId, essayText }] }, headers),
    grade: (sectionId: string, essayText?: string) =>
      send('POST', '/api/ai-grading/writing', { attemptId: attempt.id, sectionId, essayText }, headers),
    submit: () => send('POST', `/api/attempts/${attempt.id}/submit`, {}, headers),
  };
}

const taskSection = (detail: any, n: number) => detail.submissions.find((s: any) => s.sectionNumber === n).sectionId;
const taskOf = (detail: any, sectionId: string) => detail.submissions.find((s: any) => s.sectionId === sectionId);

describe('Writing: graded per task, closed only by submitting', () => {
  it('stays open after one task is graded and hides the sample answer', async () => {
    if (!dbConnected) return;
    const a = await start();
    await a.save(a.task1, 'my first task');
    const first = await a.grade(a.task1);
    expect(first.json.data.attemptStatus).toBe('in_progress');
    expect(first.json.data.answerKey).toBeUndefined();
    expect(first.json.data.feedback.sampleAnswer).toBeNull();

    expect((await a.save(a.task2, 'my second task')).status).toBe(200);
    let detail = await a.get();
    expect(detail.status).toBe('in_progress');
    expect(taskOf(detail, a.task1).rubricScores.lexicalResource).toBe(6);
    expect(taskOf(detail, a.task1).aiFeedback.sampleAnswer).toBeNull();

    // Editing a graded essay throws its grade away
    await a.save(a.task1, 'my first task, rewritten');
    detail = await a.get();
    expect(taskOf(detail, a.task1).gradedAt).toBeNull();

    const submitted = await a.submit();
    expect(submitted.json.data.status).toBe('submitted');
    expect(submitted.json.data.bandScore).toBeNull();
    expect((await a.grade(a.task1, 'changed after submitting')).status).toBe(400);
    expect((await a.save(a.task1, 'too late')).status).toBe(400);

    expect((await a.grade(a.task1)).json.data.attemptStatus).toBe('submitted');
    expect((await a.grade(a.task2)).json.data.attemptStatus).toBe('graded');
    detail = await a.get();
    expect(detail.bandScore).toBe(7); // (6 + 2 x 7.5) / 3
    expect(detail.resultBreakdown.tasks).toHaveLength(2);
  });

  it('never sends an empty task to the grader', async () => {
    if (!dbConnected) return;
    const before = graded.length;
    const blank = await start();
    const result = (await blank.submit()).json.data;
    expect(result.status).toBe('graded');
    expect(result.bandScore).toBe(0);
    expect(result.submissions.map((s: any) => s.aiModel)).toEqual(['not_attempted', 'not_attempted']);
    expect((await blank.grade(blank.task1)).status).toBe(400);

    const half = await start();
    await half.save(half.task2, 'only the essay');
    await half.save(half.task1, '   ');
    expect((await half.submit()).json.data.status).toBe('submitted');
    expect(graded.length).toBe(before);

    expect((await half.grade(half.task2)).json.data.attemptStatus).toBe('graded');
    expect((await half.get()).bandScore).toBe(5); // (0 + 2 x 7.5) / 3
    expect(graded.slice(before)).toEqual([2]);
  });

  it('closes when both tasks are graded at the same moment', async () => {
    if (!dbConnected) return;
    for (let round = 0; round < 5; round++) {
      const a = await start();
      await a.save(a.task1, 'one');
      await a.save(a.task2, 'two');
      await a.submit();
      await Promise.all([a.grade(a.task1), a.grade(a.task2)]);
      expect((await a.get()).status).toBe('graded');
    }
  });

  it('does not overwrite an essay saved while the grader was working', async () => {
    if (!dbConnected) return;
    const a = await start();
    await a.save(a.task1, 'old text');
    duringGrading = () => a.save(a.task1, 'newer text');
    const result = await a.grade(a.task1);
    duringGrading = null;
    expect(result.status).toBe(409);
    const task = taskOf(await a.get(), a.task1);
    expect(task.essayText).toBe('newer text');
    expect(task.gradedAt).toBeNull();
  });
});

describe('Writing: what a grade costs', () => {
  it('charges once per essay, however often it is asked for', async () => {
    if (!dbConnected) return;
    const a = await start();
    const credits = await a.credits();
    await a.save(a.task1, 'one essay');
    await a.submit();
    const before = graded.length;
    const together = await Promise.all([a.grade(a.task1), a.grade(a.task1), a.grade(a.task1)]);
    expect(together.map((r) => r.status)).toEqual([200, 200, 200]);
    const again = await a.grade(a.task1);
    expect(again.json.data).toEqual(together[0]!.json.data);
    expect(again.json.data.attemptBandScore).toBe(2); // (6 + 2 x 0) / 3
    expect(graded.length).toBe(before + 1);
    expect(await a.credits()).toBe(credits - 1);
  });

  it('gives the credit back when the grader fails', async () => {
    if (!dbConnected) return;
    const a = await start();
    const credits = await a.credits();
    await a.save(a.task1, 'one essay');
    duringGrading = async () => {
      expect(await a.credits()).toBe(credits - 1);
      throw new LlmException();
    };
    const failed = await a.grade(a.task1);
    duringGrading = null;
    expect([failed.status, failed.json.error.code]).toEqual([502, 'LLM_FAILED']);
    expect(await a.credits()).toBe(credits);
    expect((await a.grade(a.task1)).status).toBe(200);
  });

  it('refuses without credits, and never goes below zero', async () => {
    if (!dbConnected) return;
    const a = await start();
    const texts = Array.from({ length: (await a.credits()) + 2 }, (_, i) => `essay number ${i}`);
    const results = await Promise.all(texts.map((text) => a.grade(a.task1, text)));
    expect(results.filter((r) => r.status === 402)).toHaveLength(2);
    expect(await a.credits()).toBeGreaterThanOrEqual(0);
  });

  it('grades a guest only after submitting', async () => {
    if (!dbConnected) return;
    const a = await start(asGuest);
    await a.save(a.task1, 'one essay');
    expect((await a.grade(a.task1)).json.error.code).toBe('SUBMIT_FIRST');
    await a.submit();
    expect((await a.grade(a.task1)).status).toBe(200);
  });

  it('gives the grader the task, and keeps one attempt when a submit is repeated', async () => {
    if (!dbConnected) return;
    const headers = await asGuest();
    const body = { id: crypto.randomUUID(), essays: [{ sectionNumber: 1, essayText: 'one essay' }], timeSpentSeconds: 60 };
    const submit = () => send('POST', '/api/tests/gt-writing-mock-1/submit', body, headers);
    const [first, second] = [await submit(), await submit()];
    expect([first.json.data.id, second.json.data.id]).toEqual([body.id, body.id]);
    await send('POST', '/api/ai-grading/writing', { attemptId: body.id, sectionId: taskSection(first.json.data, 1) }, headers);
    expect(JSON.stringify(lastTask)).toContain('Write a letter to the Head of Public Transport');
  });
});

describe('Speaking', () => {
  it('stays open while parts are graded one by one, and is graded once all are', async () => {
    if (!dbConnected) return;
    const guest = await send('POST', '/api/auth/guest', {});
    const headers = { 'x-guest-token': guest.json.data.guestSession.guestToken as string };
    const attempt = (await send('POST', '/api/attempts', { testId: 'speaking-mock-1-urban-life' }, headers)).json.data;
    const grade = (sectionId: string) =>
      send('POST', '/api/ai-grading/speaking/grade', { attemptId: attempt.id, sectionId, transcript: 'I live in a quiet street.' }, headers);
    const [first, ...rest] = attempt.sections.map((s: any) => s.id as string);

    expect((await grade(first)).json.data.attemptStatus).toBe('in_progress');
    const submitted = await send('POST', `/api/attempts/${attempt.id}/submit`, {}, headers);
    expect(submitted.json.data.status).toBe(rest.length ? 'submitted' : 'graded');
    for (const sectionId of rest) await grade(sectionId);
    const done = (await send('GET', `/api/attempts/${attempt.id}`, undefined, headers)).json.data;
    expect(done.status).toBe('graded');
    expect(done.bandScore).not.toBeNull();
  });
});
