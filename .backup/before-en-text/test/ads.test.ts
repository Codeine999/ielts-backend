import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { prismaService } from '../src/database/prisma.service';

const app = createApp({ rateLimiter: new SlidingWindowRateLimiter() });
const stamp = Date.now();
const userIds: string[] = [];
const adIds: string[] = [];
let dbConnected = false;

async function call(path: string, method = 'GET', token?: string, body?: unknown) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

async function register(name: string) {
  const { json } = await call('/api/auth/register', 'POST', undefined, {
    email: `ads_${name}_${stamp}@bandwise.app`,
    password: 'SecurePassword123!',
    firstName: 'Ads',
    lastName: name,
    phone: '+66800000000',
    country: 'Thailand',
  });
  userIds.push(json.data.user.id);
  return { id: json.data.user.id as string, token: json.data.tokens.accessToken as string };
}

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});

afterAll(async () => {
  if (dbConnected) {
    await prismaService.ad.deleteMany({ where: { id: { in: adIds } } });
    await prismaService.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prismaService.onModuleDestroy();
});

describe('Ads', () => {
  it('shows ads to everyone except subscribers, and only admins manage them', async () => {
    if (!dbConnected) return;
    const member = await register('member');
    const admin = await register('admin');
    await prismaService.user.update({ where: { id: admin.id }, data: { role: 'admin' } });

    const ad = { title: 'IELTS course', targetUrl: 'https://example.com/course' };
    expect((await call('/api/admin/ads', 'POST', member.token, ad)).status).toBe(403);
    for (const bad of [{ targetUrl: 'javascript:alert(1)' }, { startsAt: '2030-02-01', endsAt: '2030-01-01' }]) {
      const { status } = await call('/api/admin/ads', 'POST', admin.token, { ...ad, ...bad });
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
    }

    const created = await call('/api/admin/ads', 'POST', admin.token, ad);
    expect(created.status).toBe(201);
    adIds.push(created.json.data.id);

    expect((await call('/api/ads')).json.data.ad).not.toBeNull();
    expect((await call('/api/ads', 'GET', member.token)).json.data.ad).not.toBeNull();
    expect((await call('/api/ads', 'GET', admin.token)).json.data.ad).toBeNull();
    expect((await call('/api/ads', 'GET', 'not-a-token')).status).toBe(401);

    const plan = await prismaService.plan.create({
      data: { code: `ads_test_${stamp}`, name: 'Ads test', priceSatang: 100, billingInterval: 'month' },
    });
    const subscribe = (currentPeriodEnd: Date) =>
      prismaService.subscription.create({
        data: {
          userId: member.id,
          planId: plan.id,
          provider: 'mock',
          status: 'active',
          currentPeriodStart: new Date(0),
          currentPeriodEnd,
        },
      });
    const sub = await subscribe(new Date(Date.now() + 86_400_000));
    expect((await call('/api/ads', 'GET', member.token)).json.data.ad).toBeNull();
    // An ended period brings the ads back.
    await prismaService.subscription.update({ where: { id: sub.id }, data: { currentPeriodEnd: new Date(1) } });
    expect((await call('/api/ads', 'GET', member.token)).json.data.ad).not.toBeNull();
    await prismaService.subscription.delete({ where: { id: sub.id } });
    await prismaService.plan.delete({ where: { id: plan.id } });

    const id = created.json.data.id;
    expect((await call(`/api/admin/ads/${id}`, 'PATCH', admin.token, { isActive: false })).status).toBe(200);
    const shown = (await call('/api/ads')).json.data.ad;
    expect(shown?.id).not.toBe(id);
    expect((await call(`/api/admin/ads/${id}`, 'DELETE', admin.token)).status).toBe(200);
    expect((await call(`/api/admin/ads/${id}`, 'DELETE', admin.token)).status).toBe(404);
  });
});
