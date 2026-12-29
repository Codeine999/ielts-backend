import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { prismaService } from '../src/database/prisma.service';
import listening from '../prisma/data/listening/listening-1.json';
import reading from '../prisma/data/reading/four-day-week.json';

const app = createApp({ rateLimiter: new SlidingWindowRateLimiter() });
const stamp = Date.now();
const email = `ielts_admin_${stamp}@bandwise.app`;
const slugs = [`add-listening-${stamp}`, `add-reading-${stamp}`];
let dbConnected = false;
let token = '';

async function add(body: unknown, query = '') {
  const res = await app.handle(
    new Request(`http://localhost/api/admin/ielts/add${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(async () => {
  if (dbConnected) {
    await prismaService.test.deleteMany({ where: { slug: { in: slugs } } });
    await prismaService.user.deleteMany({ where: { email } });
  }
  await prismaService.onModuleDestroy();
});

describe('POST /api/admin/ielts/add', () => {
  it('adds a paper of the skill named in the body, for admins only', async () => {
    if (!dbConnected) return;
    const registered = await app.handle(
      new Request('http://localhost/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password: 'SecurePassword123!',
          firstName: 'Ielts',
          lastName: 'Admin',
          phone: '+66800000000',
          country: 'Thailand',
        }),
      }),
    );
    token = ((await registered.json()) as any).data.tokens.accessToken;
    const paper = { ...listening, skill: 'listening', id: slugs[0] };

    expect((await add(paper)).status).toBe(403);
    await prismaService.user.update({ where: { email }, data: { role: 'admin' } });

    const created = await add(paper);
    expect(created.status).toBe(201);
    expect(created.json.data).toMatchObject({ skill: 'listening', action: 'created', slug: slugs[0] });
    expect(created.json.data.partsWithoutAudio).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect((await add(paper)).json.data.action).toBe('unchanged');

    const changed = { ...paper, title: 'Another title' };
    expect((await add(changed)).status).toBe(409);
    expect((await add(changed, '?replace=true')).json.data.action).toBe('replaced');
    // The id belongs to a listening test, and a listening paper is not a reading one.
    expect((await add({ ...reading, skill: 'reading', id: slugs[0] })).status).toBe(409);

    const added = await add({ ...reading, skill: 'reading', id: slugs[1] });
    expect(added.status).toBe(201);
    expect(added.json.data.partsWithoutAudio).toBeUndefined();

    for (const bad of [{ ...paper, skill: 'toeic' }, { ...listening, id: slugs[0] }, { skill: 'writing', id: 'x' }]) {
      const { status } = await add(bad);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
    }
  });
});
