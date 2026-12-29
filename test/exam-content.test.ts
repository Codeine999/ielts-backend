import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { importContent, loadFiles } from '../prisma/import-content';
import { createApp } from '../src/app.module';
import { HttpException } from '../src/common/exceptions/http.exception';
import { prismaService } from '../src/database/prisma.service';
import { createAiProviders } from '../src/lib/ai/ai-providers';
import { createExamContentService } from '../src/modules/exam-content/exam-content.module';
import { toScript } from '../src/modules/exam-content/listening/listening.content';

const app = createApp();
const service = createExamContentService(prismaService, createAiProviders(null));
const get = async (path: string): Promise<any> => (await app.handle(new Request(`http://localhost${path}`))).json();
const errorOf = async (run: () => unknown) => {
  try {
    await run();
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error('Expected an exception');
};

let dbConnected = false;
beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
  if (dbConnected) await importContent(prismaService);
});
afterAll(() => prismaService.onModuleDestroy());

describe('Exam content schemas', () => {
  it('publishes a JSON Schema for every skill', async () => {
    for (const skill of ['reading', 'listening', 'writing', 'speaking'])
      expect((await get(`/api/exam-content/${skill}/schema`)).data).toMatchObject({ type: 'object', required: expect.arrayContaining(['id', 'title']) });
  });

  it('rejects broken papers with a reason, and warns where a paper differs from the real exam', async () => {
    const [writing] = loadFiles('writing') as any[];
    const broken = structuredClone(writing);
    broken.tasks[0].chart.groups[0].values.pop();
    expect((await errorOf(() => service.validate('writing', broken))).statusCode).toBe(400);
    expect(service.validate('writing', writing).warnings).toEqual(['Task 1: no model answer', 'Task 2: no model answer']);

    const [listening] = loadFiles('listening') as any[];
    const noSpeaker = structuredClone(listening);
    noSpeaker.parts[0].texts[0].paragraphs[0].text = 'Good morning';
    const { details } = await errorOf(() => service.validate('listening', noSpeaker));
    expect(JSON.stringify(details)).toContain('Speaker: text');
    expect(service.validate('listening', listening).warnings).toHaveLength(4); // no recordings yet
    expect(toScript('Agent: Hi.\nCaller: At 10:30?')).toEqual([
      { speaker: 'Agent', text: 'Hi.' },
      { speaker: 'Caller', text: 'At 10:30?' },
    ]);
  });
});

describe('Exam content papers', () => {
  it('returns Writing and Speaking papers exactly as their files, minus what the candidate must not see', async () => {
    if (!dbConnected) return;
    for (const skill of ['writing', 'speaking'] as const)
      for (const file of loadFiles(skill)) {
        // Recorded question audio is added by the server and is not part of a file
        const { audio: _, ...data } = (await get(`/api/exam-content/${skill}/papers/${file.id}`)).data;
        expect(data).toEqual(file);
      }
  });

  it('never sends a Listening script or answer, through either endpoint', async () => {
    if (!dbConnected) return;
    const [file] = loadFiles('listening') as any[];
    const line = file.parts[0].texts[0].paragraphs[0].text;
    for (const path of ['/api/exam-content/listening/papers/listening-1', '/api/tests/listening-1', '/api/tests/listening-1.json']) {
      const body = JSON.stringify(await get(path));
      expect(body).toContain('Moving to a storage unit');
      expect(body).not.toContain(line);
      expect(body).not.toMatch(/"accepted"|"teach"/);
    }
    expect((await get('/api/exam-content/reading/papers/listening-1')).error.code).toBe('NOT_FOUND');
  });

  it('reports a changed paper instead of overwriting it, and hides model answers', async () => {
    if (!dbConnected) return;
    const id = `writing-test-${Date.now()}`;
    const [writing] = loadFiles('writing') as any[];
    const paper = { ...structuredClone(writing), id };
    try {
      expect((await service.import('writing', paper)).action).toBe('created');
      paper.tasks[0].sampleAnswer = 'The chart compares four ways of travelling.';
      expect((await service.import('writing', paper)).action).toBe('different');
      expect((await service.import('writing', paper, true)).action).toBe('replaced');
      expect((await service.import('writing', paper)).action).toBe('unchanged');
      for (const path of [`/api/exam-content/writing/papers/${id}`, `/api/tests/${id}`])
        expect(JSON.stringify(await get(path))).not.toContain('four ways of travelling');
      expect((await errorOf(() => service.import('speaking', { ...(loadFiles('speaking')[0] as object), id }))).statusCode).toBe(409);
    } finally {
      await prismaService.test.deleteMany({ where: { slug: id } });
    }
  });

  it('keeps admin routes for admins', async () => {
    for (const path of ['writing', 'writing/validate', 'listening/papers/listening-1/audio']) {
      const res = await app.handle(new Request(`http://localhost/api/admin/exam-content/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
      expect(res.status).toBe(401);
    }
  });
});

describe('AI providers', () => {
  it('says clearly what is not connected, and checks what a provider returns', async () => {
    const ai = createAiProviders(null);
    expect(ai.status()).toEqual({ gradeWriting: 'rule_based', gradeSpeaking: 'rule_based', transcribe: 'not_connected', synthesize: 'not_connected' });
    expect(await errorOf(() => ai.transcribe({ audioUrl: 'x' }))).toMatchObject({ statusCode: 501, errorCode: 'PROVIDER_NOT_CONNECTED' });

    const fake = createAiProviders(null, { transcribe: async () => ({ text: 'hello', durationSeconds: 1, words: [], model: 'fake' }) });
    expect((await fake.transcribe({ audioUrl: 'x' })).text).toBe('hello');
    const malformed = createAiProviders(null, { transcribe: async () => ({ text: 5 }) as any });
    expect(malformed.transcribe({ audioUrl: 'x' })).rejects.toThrow();
  });

  it('records missing Listening audio through the provider', async () => {
    if (!dbConnected) return;
    const id = `listening-test-${Date.now()}`;
    const scripts: number[] = [];
    const recording = createExamContentService(
      prismaService,
      createAiProviders(null, {
        synthesize: async ({ script }) => {
          scripts.push(script.length);
          return { audioUrl: `https://cdn.example.com/${scripts.length}.mp3`, durationSeconds: 60, model: 'fake' };
        },
      }),
    );
    try {
      await service.import('listening', { ...(loadFiles('listening')[0] as object), id });
      expect((await errorOf(() => service.createAudio(id))).statusCode).toBe(501);
      expect((await recording.createAudio(id)).parts).toHaveLength(4);
      expect(scripts).toEqual([22, 11, 23, 11]);
      expect((await recording.createAudio(id)).parts).toEqual([]);
      expect((await get(`/api/exam-content/listening/papers/${id}`)).data.parts[3].audioUrl).toBe('https://cdn.example.com/4.mp3');
    } finally {
      await prismaService.test.deleteMany({ where: { slug: id } });
    }
  });
});
