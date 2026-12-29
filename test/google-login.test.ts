import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { prismaService } from '../src/database/prisma.service';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { sha256Base64Url } from '../src/common/utils/crypto.util';
import { GoogleOAuthClient, webOrigin, type GoogleProfile } from '../src/modules/auth/google-oauth';

const run = Date.now();
const email = (name: string) => `google-${name}-${run}@example.com`;
const password = 'SecurePassword123!';

const rateLimiter = new SlidingWindowRateLimiter();
beforeEach(() => rateLimiter.clear());

let profile: GoogleProfile;
let exchanged: { code: string; codeVerifier: string }[] = [];
const app = createApp({
  prisma: prismaService,
  rateLimiter,
  google: {
    authorizationUrl: (input) => `https://google.test/auth?${new URLSearchParams(input)}`,
    exchange: async (input) => {
      exchanged.push(input);
      if (input.code === 'broken') throw new Error('exchange failed');
      return profile;
    },
  },
});

/** A browser: keeps cookies between requests. */
function browser() {
  const jar = new Map<string, string>();
  const send = async (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method: init.method ?? 'GET',
        headers: {
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
          ...init.headers,
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
      }),
    );
    for (const cookie of res.headers.getSetCookie()) {
      const [pair = ''] = cookie.split(';');
      const [name = '', value = ''] = pair.split('=');
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    return res;
  };
  const start = async (returnTo = '/study-plan') => {
    const res = await send(`/api/auth/google?${new URLSearchParams({ returnTo, timezone: 'Asia/Tokyo' })}`);
    expect(res.status).toBe(302);
    return new URL(res.headers.get('location')!).searchParams;
  };
  const google = async (person: Partial<GoogleProfile> & { sub: string; email: string }, returnTo?: string) => {
    profile = { emailVerified: true, firstName: 'Nok', lastName: 'Dee', ...person };
    const state = (await start(returnTo)).get('state')!;
    const res = await send(`/api/auth/google/callback?${new URLSearchParams({ state, code: 'ok', scope: 'openid' })}`);
    expect(res.status).toBe(302);
    return res.headers.get('location')!;
  };
  return { jar, send, start, google };
}

const register = (client: ReturnType<typeof browser>, address: string) =>
  client.send('/api/auth/register', {
    method: 'POST',
    body: { email: address, password, firstName: 'A', lastName: 'B', country: 'Thailand', phone: '0800000000' },
  });

const signedInAs = async (client: ReturnType<typeof browser>) => {
  const res = await client.send('/api/auth/refresh', { method: 'POST' });
  return res.status === 200 ? ((await res.json()) as any).data.user : null;
};

let dbConnected = false;
beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});
afterEach(() => {
  exchanged = [];
});
afterAll(async () => {
  if (dbConnected) await prismaService.user.deleteMany({ where: { email: { endsWith: `-${run}@example.com` } } });
  await prismaService.onModuleDestroy();
});

describe('Google login', () => {
  it('creates an account once, and finds it again even when the email at Google changes', async () => {
    if (!dbConnected) return;
    const client = browser();
    const sub = `new-${run}`;
    expect(await client.google({ sub, email: email('new') })).toBe(`${webOrigin}/study-plan?google=ok`);
    const user = await signedInAs(client);
    expect(user).toMatchObject({ email: email('new'), name: 'Nok Dee', phone: null });
    expect(user.profile).toMatchObject({ timezone: 'Asia/Tokyo', aiCreditsBalance: 3 });

    const later = browser();
    await later.google({ sub, email: email('changed') });
    expect((await signedInAs(later)).id).toBe(user.id);
  });

  it('proves the login with PKCE and state, and each trip works once', async () => {
    if (!dbConnected) return;
    const client = browser();
    profile = { sub: `pkce-${run}`, email: email('pkce'), emailVerified: true, firstName: '', lastName: '' };
    const params = await client.start();
    const callback = `/api/auth/google/callback?state=${params.get('state')}&code=ok`;
    const cookie = client.jar.get('bw_google')!;

    // Someone else's browser, which never started this login
    expect((await browser().send(callback)).headers.get('location')).toEndWith('google=failed');
    expect(exchanged).toHaveLength(0);

    expect((await client.send(callback)).headers.get('location')).toEndWith('google=ok');
    expect(await sha256Base64Url(exchanged[0]!.codeVerifier)).toBe(params.get('codeChallenge')!);
    expect(client.jar.has('bw_google')).toBe(false);
    expect((await signedInAs(client)).name).toBe(`google-pkce-${run}`);

    client.jar.set('bw_google', cookie);
    expect((await client.send(callback.replace(/state=[^&]+/, 'state=forged'))).headers.get('location')).toEndWith('google=failed');
  });

  it('links the account with the same email, and shuts out whoever set its password', async () => {
    if (!dbConnected) return;
    const squatter = browser();
    const registered = ((await (await register(squatter, email('link'))).json()) as any).data.user;

    const owner = browser();
    expect(await owner.google({ sub: `link-${run}`, email: email('link') })).toEndWith('google=linked');
    expect((await signedInAs(owner)).id).toBe(registered.id);

    expect(await signedInAs(squatter)).toBeNull();
    const login = await squatter.send('/api/auth/login', { method: 'POST', body: { email: email('link'), password } });
    expect(login.status).toBe(401);
    // Linking happens once
    expect(await browser().google({ sub: `link-${run}`, email: email('link') })).toEndWith('google=ok');
  });

  it('rejects an unverified email, and an email already linked to another Google account', async () => {
    if (!dbConnected) return;
    const owner = browser();
    await register(owner, email('unverified'));
    const other = browser();
    expect(await other.google({ sub: `x-${run}`, email: email('unverified'), emailVerified: false })).toEndWith('google=rejected');
    expect(other.jar.has('bw_refresh')).toBe(false);
    expect(await signedInAs(owner)).not.toBeNull();

    await browser().google({ sub: `first-${run}`, email: email('taken') });
    expect(await browser().google({ sub: `second-${run}`, email: email('taken') })).toEndWith('google=rejected');
  });

  it('survives two first logins at the same moment', async () => {
    if (!dbConnected) return;
    const person = { sub: `race-${run}`, email: email('race') };
    const clients = [browser(), browser(), browser()];
    const results = await Promise.all(clients.map((client) => client.google(person)));
    expect(results.every((location) => location.endsWith('google=ok'))).toBe(true);
  });

  it('always comes back to the web app', async () => {
    if (!dbConnected) return;
    const person = { sub: `return-${run}`, email: email('return') };
    for (const evil of ['https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/.//evil.example']) {
      expect(new URL(await browser().google(person, evil)).origin).toBe(webOrigin);
    }
    expect(await browser().google(person, '/en/app/reading/all?part=2#history')).toBe(
      `${webOrigin}/en/app/reading/all?part=2&google=ok#history`,
    );

    const client = browser();
    const state = (await client.start('/learning')).get('state');
    const cancelled = await client.send(`/api/auth/google/callback?state=${state}&error=access_denied`);
    expect(cancelled.headers.get('location')).toBe(`${webOrigin}/learning?google=cancelled`);
    const again = (await client.start('/learning')).get('state');
    const broken = await client.send(`/api/auth/google/callback?state=${again}&code=broken`);
    expect(broken.headers.get('location')).toBe(`${webOrigin}/learning?google=failed`);
  });

  it('is off without credentials', async () => {
    const off = createApp({ prisma: prismaService, google: null });
    const res = await off.handle(new Request('http://localhost/api/auth/providers'));
    expect(((await res.json()) as any).data).toEqual({ google: false });
    const start = await off.handle(new Request('http://localhost/api/auth/google'));
    expect(start.headers.get('location')).toBe(`${webOrigin}/?google=failed`);
  });
});

describe('Refresh cookie', () => {
  it('is hidden from scripts, spent once, and ends with logout', async () => {
    if (!dbConnected) return;
    const client = browser();
    const res = await register(client, email('cookie'));
    const header = res.headers.getSetCookie().find((c) => c.startsWith('bw_refresh='))!;
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/api/auth');
    expect(await res.text()).not.toContain('bw_rt_');

    const stolen = new Map(client.jar);
    const both = await Promise.all([0, 1].map(() => {
      const tab = browser();
      for (const [k, v] of stolen) tab.jar.set(k, v);
      return tab.send('/api/auth/refresh', { method: 'POST' });
    }));
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);

    const login = browser();
    await login.send('/api/auth/login', { method: 'POST', body: { email: email('cookie'), password } });
    const before = login.jar.get('bw_refresh')!;
    expect((await login.send('/api/auth/logout', { method: 'POST' })).status).toBe(200);
    expect(login.jar.has('bw_refresh')).toBe(false);
    login.jar.set('bw_refresh', before);
    expect(await signedInAs(login)).toBeNull();
  });

  it('is not usable from another site, and sessions saved before the cookie still refresh', async () => {
    if (!dbConnected) return;
    const client = browser();
    await register(client, email('origin'));
    const refresh = (headers: Record<string, string>) => client.send('/api/auth/refresh', { method: 'POST', headers });
    expect((await refresh({ Origin: 'https://evil.example', 'X-Forwarded-Host': 'localhost:3000' })).status).toBe(403);
    expect((await refresh({ Origin: 'null' })).status).toBe(403);
    expect((await refresh({ Origin: webOrigin })).status).toBe(200);
    expect((await refresh({ Origin: 'http://192.168.1.5:3000', 'X-Forwarded-Host': '192.168.1.5:3000' })).status).toBe(200);

    const refreshToken = client.jar.get('bw_refresh')!;
    const old = await browser().send('/api/auth/refresh', { method: 'POST', body: { refreshToken } });
    expect(old.status).toBe(200);
  });
});

describe('GoogleOAuthClient', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const client = new GoogleOAuthClient('client-1', 'secret', 'http://localhost:3000/api/auth/google/callback');
  const claims = {
    iss: 'https://accounts.google.com', aud: 'client-1', exp: Date.now() / 1000 + 60,
    sub: '1', email: 'Nok@Gmail.com', email_verified: true, name: 'นก',
  };
  const answer = (payload: object, status = 200) => {
    const id_token = `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
    globalThis.fetch = (async () => Response.json({ id_token }, { status })) as unknown as typeof fetch;
    return client.exchange({ code: 'c', codeVerifier: 'v' });
  };

  it('reads the person from the ID token and refuses tokens meant for others', async () => {
    expect(await answer(claims)).toEqual({ sub: '1', email: 'nok@gmail.com', emailVerified: true, firstName: 'นก', lastName: '' });
    expect((await answer({ ...claims, email_verified: 'false' })).emailVerified).toBe(false);
    expect((await answer({ ...claims, email_verified: undefined })).emailVerified).toBe(false);
    for (const wrong of [{ aud: 'client-2' }, { iss: 'https://evil.example' }, { exp: 1 }]) {
      await expect(answer({ ...claims, ...wrong })).rejects.toThrow();
    }
    await expect(answer(claims, 400)).rejects.toThrow('Google token exchange failed');
  });
});
