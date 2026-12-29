import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomInt, randomUUID } from 'node:crypto';
import { createApp } from '../src/app.module';
import { resolveClientIp, toIpKey } from '../src/common/utils/client-ip.util';
import { env } from '../src/config/env.config';
import { prismaService } from '../src/database/prisma.service';

let dbConnected = false;
const app = createApp();
const saved = { limit: env.GUEST_TEST_LIMIT, hops: env.TRUSTED_PROXY_HOPS };

beforeAll(async () => {
  env.GUEST_TEST_LIMIT = 3;
  env.TRUSTED_PROXY_HOPS = 1;
  dbConnected = (await prismaService.ping()).ok;
});
afterAll(async () => {
  env.GUEST_TEST_LIMIT = saved.limit;
  env.TRUSTED_PROXY_HOPS = saved.hops;
  await prismaService.onModuleDestroy();
});

const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;

async function send(path: string, ip: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

async function newGuest(ip: string): Promise<Record<string, string>> {
  const { json } = await send('/api/auth/guest', ip, {});
  return { 'x-guest-token': json.data.guestSession.guestToken };
}

const start = (ip: string, guest: Record<string, string>, id?: string) =>
  send('/api/attempts', ip, { id, testId: 'full-1' }, guest);

describe('Client address', () => {
  const ctx = (forwarded: string) => ({
    request: new Request('http://localhost'),
    headers: { 'x-forwarded-for': forwarded },
    server: { requestIP: () => ({ address: '::ffff:172.18.0.3' }) },
  });

  it('believes only what the trusted proxies added', () => {
    expect(resolveClientIp(ctx('1.1.1.1, 2.2.2.2'), 1)).toBe('2.2.2.2');
    expect(resolveClientIp(ctx('1.1.1.1, 2.2.2.2'), 0)).toBe('172.18.0.3');
    expect(resolveClientIp(ctx('not-an-address'), 1)).toBe('172.18.0.3');
  });

  it('counts an IPv6 /64 as one address', () => {
    expect(toIpKey('2001:db8:1:2::1')).toBe(toIpKey('2001:0db8:0001:0002:ffff:ffff:ffff:ffff'));
    expect(toIpKey('2001:db8:1:2::1')).not.toBe(toIpKey('2001:db8:1:3::1'));
  });
});

describe('Guest test limit per IP address', () => {
  it('holds across guest sessions, lets a started test resume, and ends at sign-in', async () => {
    if (!dbConnected) return;
    const ip = randomIp();
    const first = await newGuest(ip);
    const id = randomUUID();
    expect((await start(ip, first, id)).status).toBe(201);
    expect((await start(ip, first)).status).toBe(201);
    expect((await start(ip, first)).status).toBe(201);

    // A new guest token does not give a new allowance, on either way of starting a test.
    const second = await newGuest(ip);
    const refused = await start(ip, second);
    expect(refused.status).toBe(403);
    expect(refused.json.error.code).toBe('GUEST_TEST_LIMIT_REACHED');
    expect((await send('/api/tests/full-1/submit', ip, { answersMap: {} }, second)).status).toBe(403);

    // A made-up entry in front of the proxy's does not change the address.
    expect((await start(`9.9.9.9, ${ip}`, second)).status).toBe(403);

    // Repeating a request is not a new test.
    expect((await start(ip, first, id)).status).toBe(201);

    // Another address is unaffected.
    const elsewhere = randomIp();
    expect((await start(elsewhere, await newGuest(elsewhere))).status).toBe(201);

    const account = await send('/api/auth/register', ip, {
      email: `quota-${randomUUID()}@example.com`,
      password: 'Password123!',
      firstName: 'Quota',
      lastName: 'Test',
      phone: '0800000000',
      country: 'TH',
    });
    const bearer = { authorization: `Bearer ${account.json.data.tokens.accessToken}` };
    expect((await start(ip, bearer)).status).toBe(201);
  });

  it('cannot be passed by sending requests at the same moment', async () => {
    if (!dbConnected) return;
    const ip = randomIp();
    const guest = await newGuest(ip);
    const results = await Promise.all(Array.from({ length: 8 }, () => start(ip, guest)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 403)).toHaveLength(5);
  });
});
