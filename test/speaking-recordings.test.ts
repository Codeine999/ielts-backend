import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { StorageService } from '../src/common/storage/storage.service';
import { prismaService } from '../src/database/prisma.service';
import { recordQuestions } from '../src/modules/attempts/ielts/speaking/question-audio';
import { createExamContentService } from '../src/modules/exam-content/exam-content.module';
import { createAiProviders } from '../src/lib/ai/ai-providers';
import paper from '../prisma/data/speaking/speaking-1.json';

const config = {
  endpoint: 'https://account.r2.cloudflarestorage.com',
  bucket: 'voices',
  publicBaseUrl: 'https://audio.example.com',
  accessKeyId: 'key',
  secretAccessKey: 'secret',
};

/** Keeps files in memory instead of the bucket, and signs links like the real one. */
class MemoryStorage extends StorageService {
  readonly files = new Map<string, string>();
  override async putObject(key: string, _data: Blob | ArrayBuffer, contentType: string) {
    this.files.set(key, contentType);
  }
  override async deleteObject(key: string) {
    this.files.delete(key);
  }
}

const recordings = new MemoryStorage(config);
const app = createApp({ rateLimiter: new SlidingWindowRateLimiter(), recordings });
const off = createApp({ rateLimiter: new SlidingWindowRateLimiter(), recordings: new StorageService({ ...config, bucket: '' }) });
const stamp = Date.now();
const slug = `speaking-rec-${stamp}`;
const emails = [`voice_a_${stamp}@bandwise.app`, `voice_b_${stamp}@bandwise.app`];
let dbConnected = false;

async function call(path: string, method = 'GET', headers: Record<string, string> = {}, body?: unknown, target = app) {
  const form = body instanceof FormData;
  const res = await target.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { ...headers, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

async function register(email: string) {
  const res = await call('/api/auth/register', 'POST', {}, {
    email,
    password: 'SecurePassword123!',
    firstName: 'Voice',
    lastName: 'Test',
    phone: '+66800000000',
    country: 'Thailand',
  });
  return { Authorization: `Bearer ${res.json.data.tokens.accessToken}` };
}

const recording = (sectionId: string, questionIndex: number, type = 'audio/webm;codecs=opus', name = 'answer.webm') => {
  const form = new FormData();
  form.set('sectionId', sectionId);
  form.set('questionIndex', String(questionIndex));
  form.set('durationSeconds', '12');
  form.set('file', new File([new Uint8Array([1, 2, 3])], name, { type }));
  return form;
};

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});

afterAll(async () => {
  if (dbConnected) {
    await prismaService.user.deleteMany({ where: { email: { in: emails } } });
    await prismaService.test.deleteMany({ where: { slug } });
  }
  await prismaService.onModuleDestroy();
});

describe('Speaking recordings', () => {
  it('saves one recording per question, plays them back and removes them with the attempt', async () => {
    if (!dbConnected) return;
    const content = createExamContentService(prismaService, createAiProviders(null), recordings);
    await content.import('speaking', { ...paper, id: slug });

    // Question audio: recorded once, kept by a later import of the same paper
    const said: string[] = [];
    const speak = async (text: string) => (said.push(text), new ArrayBuffer(3));
    const [report] = await recordQuestions(prismaService, recordings, speak, { slug });
    // 6 questions of Part 1, the two lines of Part 2, 4 of Part 3
    expect(report).toEqual({ slug, recorded: 12 });
    expect((await recordQuestions(prismaService, recordings, speak, { slug }))[0]!.recorded).toBe(0);
    expect((await content.import('speaking', { ...paper, id: slug })).action).toBe('unchanged');
    const published = (await call(`/api/exam-content/speaking/papers/${slug}`)).json.data;
    expect(published.audio.part1['0']).toStartWith(`https://audio.example.com/speaking-questions/${slug}/1-0-`);
    expect(Object.keys(published.audio.part2).sort()).toEqual(['0', 'prepare']);

    const owner = await register(emails[0]!);
    const other = await register(emails[1]!);
    expect((await call('/api/ielts/speaking/recordings')).json.data).toEqual({ uploads: true });
    expect((await call('/api/ielts/speaking/recordings', 'GET', {}, undefined, off)).json.data).toEqual({ uploads: false });

    const attempt = (await call('/api/ielts/speaking/attempts', 'POST', owner, { testId: slug })).json.data;
    const [p1, p2] = attempt.sections;
    const base = `/api/ielts/speaking/attempts/${attempt.id}`;
    const send = (form: FormData, who = owner, target = app) => call(`${base}/recordings`, 'POST', who, form, target);

    expect((await send(recording(p1.id, 0), owner, off)).json.error.code).toBe('STORAGE_NOT_CONFIGURED');
    expect((await send(recording(p1.id, 0), other)).status).toBe(403);
    expect((await send(recording(p1.id, 6))).status).toBe(400);
    expect((await send(recording(p1.id, 0, 'text/html', 'page.html'))).status).toBe(400);
    expect(recordings.files.size).toBe(12);

    const first = await send(recording(p2.id, 0));
    expect(first.json).toMatchObject({ success: true });
    expect((await send(recording(p1.id, 1))).status).toBe(200);
    // Sent again: replaces the first one, in the database and in the bucket
    expect((await send(recording(p1.id, 1))).status).toBe(200);
    expect([...recordings.files.keys()].filter((k) => k.startsWith('speaking/'))).toHaveLength(2);

    const list = (await call(`${base}/recordings`, 'GET', owner)).json.data;
    expect(list.map((r: any) => [r.sectionNumber, r.questionIndex])).toEqual([[1, 1], [2, 0]]);
    expect(list[0].prompt).toBe(paper.part1[0]!.questions[1]!);
    expect(list[0].url).toContain('X-Amz-Signature=');
    expect((await call(`${base}/recordings`, 'GET', other)).status).toBe(403);

    const submitted = (await call(`${base}/submit`, 'POST', owner, {})).json.data;
    expect([submitted.status, submitted.answeredCount, submitted.bandScore]).toEqual(['submitted', 2, null]);
    expect((await send(recording(p1.id, 2))).status).toBe(400);
    // A submitted attempt with recordings is not blank, so it earns XP
    expect((await call('/api/users/me', 'GET', owner)).json.data.level.xp).toBeGreaterThan(0);

    expect((await call(base, 'DELETE', owner)).status).toBe(200);
    expect([...recordings.files.keys()].filter((k) => k.startsWith('speaking/'))).toHaveLength(0);
    expect(await prismaService.speakingResponse.count({ where: { attemptId: attempt.id } })).toBe(0);
  });
});
