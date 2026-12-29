import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { importContent, loadFiles } from '../prisma/import-content';
import { createApp } from '../src/app.module';
import { prismaService } from '../src/database/prisma.service';

let dbConnected = false;
const app = createApp();
const get = async (path: string): Promise<any> => (await app.handle(new Request(`http://localhost${path}`))).json();

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(() => prismaService.onModuleDestroy());

describe('Content import', () => {
  it('stores every file of every skill and is safe to repeat', async () => {
    if (!dbConnected) return;
    await importContent(prismaService);
    const again = await importContent(prismaService);
    for (const skill of ['reading', 'listening', 'writing', 'speaking'] as const) {
      const ids = loadFiles(skill).map((f) => f.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(again[skill]).toEqual({ created: [], replaced: [], different: [], unchanged: ids });
    }
  });

  it('serves each Reading test without its answers', async () => {
    if (!dbConnected) return;
    const index = (await get('/api/tests/index.json')) as { id: string; questionCount: number }[];
    for (const file of loadFiles('reading') as any[]) {
      const count = file.parts.flatMap((p: any) => p.sections.flatMap((s: any) => s.questions)).length;
      expect(index.find((t) => t.id === file.id)?.questionCount).toBe(count);
      const paper = await get(`/api/tests/${file.id}.json`);
      expect(paper.parts.map((p: any) => p.texts)).toEqual(file.parts.map((p: any) => p.texts));
      const questions = paper.parts.flatMap((p: any) => p.sections.flatMap((s: any) => s.questions));
      expect(questions).toHaveLength(count);
      expect(questions.every((q: any) => q.answer === '' && q.teach === undefined)).toBe(true);
    }
  });
});

describe('Autosave', () => {
  it('keeps the full state of an open attempt, including removed flags and cleared answers', async () => {
    if (!dbConnected) return;
    let guestId: string | undefined;
    const send = async (method: string, path: string, body?: unknown, token = ''): Promise<any> =>
      (
        await app.handle(
          new Request(`http://localhost${path}`, {
            method,
            headers: { 'content-type': 'application/json', 'x-guest-token': token },
            body: body ? JSON.stringify(body) : undefined,
          }),
        )
      ).json();
    try {
      const { id: createdId, guestToken: token } = (await send('POST', '/api/auth/guest', {})).data.guestSession;
      guestId = createdId;
      const { id } = (await send('POST', '/api/attempts', { testId: 'full-1', selectedParts: [0] }, token)).data;
      const save = (body: unknown) => send('PATCH', `/api/attempts/${id}`, body, token);
      await save({ answersMap: { 1: 'A', 2: 'B' }, flags: [1, 2], timeSpentSeconds: 9 });
      await save({ answersMap: { 1: '', 2: 'B' }, flags: [2], highlights: { '0.0.0': [[0, 4]] } });
      const { data } = await send('GET', `/api/attempts/${id}`, undefined, token);
      expect(data).toMatchObject({ status: 'in_progress', timeSpentSeconds: 9, highlights: { '0.0.0': [[0, 4]] } });
      expect(data.savedAnswers.map((a: any) => [a.questionNumber, a.userAnswer, a.isFlagged])).toEqual([
        [1, '', false],
        [2, 'B', true],
      ]);
      expect(JSON.stringify(data)).not.toContain('acceptedAnswers');

      const chosen = randomUUID();
      const start = () => send('POST', '/api/attempts', { id: chosen, testId: 'full-1' }, token);
      const [first, second] = await Promise.all([start(), start()]);
      expect([first.data.id, second.data.id, (await start()).data.id]).toEqual([chosen, chosen, chosen]);
      const { id: otherGuestId, guestToken: other } = (await send('POST', '/api/auth/guest', {})).data.guestSession;
      const stolen = await send('POST', '/api/attempts', { id: chosen, testId: 'full-1' }, other);
      await prismaService.guestSession.delete({ where: { id: otherGuestId } });
      expect(stolen.data?.id).toBeUndefined();
    } finally {
      if (guestId) await prismaService.guestSession.delete({ where: { id: guestId } });
    }
  });
});

describe('pgvector', () => {
  it('stores paragraph embeddings and returns the nearest first', async () => {
    if (!dbConnected) return;
    const passage = await prismaService.sectionPassage.findFirstOrThrow();
    const model = `test-${randomUUID()}`;
    const vectors = { 0: '[1,0,0]', 1: '[0,1,0]', 2: '[0.9,0.1,0]' };
    try {
      for (const [index, vector] of Object.entries(vectors)) {
        await prismaService.$executeRaw`
          INSERT INTO passage_embeddings (id, passage_id, paragraph_index, model, content, embedding)
          VALUES (${randomUUID()}::uuid, ${passage.id}::uuid, ${Number(index)}, ${model}, '', ${vector}::vector)`;
      }
      const rows = await prismaService.$queryRaw<{ paragraph_index: number }[]>`
        SELECT paragraph_index FROM passage_embeddings WHERE model = ${model}
        ORDER BY embedding <=> '[1,0,0]'::vector`;
      expect(rows.map((r) => r.paragraph_index)).toEqual([0, 2, 1]);
    } finally {
      await prismaService.passageEmbedding.deleteMany({ where: { model } });
    }
  });
});
