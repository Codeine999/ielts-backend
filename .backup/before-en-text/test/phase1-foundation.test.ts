import { describe, expect, it } from 'bun:test';
import { Elysia } from 'elysia';
import {
  calculateAcademicReadingBand,
  calculateGeneralTrainingReadingBand,
  calculateListeningBand,
  calculateObjectiveAttemptBand,
  calculateOverallBand,
  roundToIeltsBand,
} from '../src/common/utils/band-calculator.util';
import {
  expandParentheticalVariants,
  gradeObjectiveAnswer,
} from '../src/common/utils/answer-grader.util';
import {
  diffUtcCalendarDays,
  getIsoWeekday,
  getStudyDateContext,
} from '../src/common/utils/timezone.util';
import { StorageService } from '../src/common/storage/storage.service';
import {
  createRateLimitGuard,
  SlidingWindowRateLimiter,
} from '../src/common/guards/rate-limit.guard';
import { accessJwtPlugin, createAuthGuard } from '../src/common/guards/auth.guard';
import { httpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { createApp } from '../src/app.module';
import type { PrismaService } from '../src/database/prisma.service';

describe('Phase 1 — IELTS Band Score Calculator', () => {
  it('converts Academic Reading, General Training Reading, and Listening 0-40 tables accurately', () => {
    // Academic Reading vs GT Reading at 30/40: Academic = 7.0, GT = 6.0
    expect(calculateAcademicReadingBand(30)).toBe(7.0);
    expect(calculateGeneralTrainingReadingBand(30)).toBe(6.0);

    // Boundary checks
    expect(calculateAcademicReadingBand(39)).toBe(9.0);
    expect(calculateGeneralTrainingReadingBand(40)).toBe(9.0);
    expect(calculateGeneralTrainingReadingBand(39)).toBe(8.5);
    expect(calculateListeningBand(35)).toBe(8.0);
    expect(calculateListeningBand(32)).toBe(7.5);
    expect(calculateListeningBand(0)).toBe(0.0);
  });

  it('rounds Overall Band using official IELTS .25 -> .5 and .75 -> 1.0 rules', () => {
    expect(roundToIeltsBand(6.125)).toBe(6.0);
    expect(roundToIeltsBand(6.25)).toBe(6.5);
    expect(roundToIeltsBand(6.625)).toBe(6.5);
    expect(roundToIeltsBand(6.75)).toBe(7.0);

    expect(
      calculateOverallBand({
        reading: 6.5,
        listening: 6.5,
        writing: 5.0,
        speaking: 7.0, // mean = 6.25 -> 6.5
      }),
    ).toBe(6.5);

    expect(
      calculateOverallBand({
        reading: 6.5,
        listening: 6.5,
        writing: 5.5,
        speaking: 6.0, // mean = 6.125 -> 6.0
      }),
    ).toBe(6.0);

    expect(
      calculateOverallBand({
        reading: 4.0,
        listening: 3.5,
        writing: 4.0,
        speaking: 3.5, // mean = 3.75 -> 4.0
      }),
    ).toBe(4.0);
  });

  it('returns null bandScore when attempting a single section', () => {
    expect(
      calculateObjectiveAttemptBand({
        skill: 'reading',
        module: 'academic',
        sectionId: '550e8400-e29b-41d4-a716-446655440000',
        correctCount: 13,
        totalQuestions: 13,
      }),
    ).toBeNull();

    expect(
      calculateObjectiveAttemptBand({
        skill: 'reading',
        module: 'academic',
        format: 'single_section',
        correctCount: 5,
        totalQuestions: 5,
      }),
    ).toBeNull();

    expect(
      calculateObjectiveAttemptBand({
        skill: 'reading',
        module: 'general_training',
        format: 'full_test',
        sectionId: null,
        correctCount: 34,
        totalQuestions: 40,
      }),
    ).toBe(7.0);
  });
});

describe('Phase 1 — Smart IELTS Answer Grader', () => {
  it('normalizes whitespace, casing, punctuation, US/UK spelling, contractions, and optional parentheses', () => {
    expect(expandParentheticalVariants('(the) urban allotment(s)')).toEqual(
      expect.arrayContaining([
        'urban allotment',
        'urban allotments',
        'the urban allotment',
        'the urban allotments',
      ]),
    );

    // US/UK spelling equivalence
    expect(
      gradeObjectiveAnswer('  City Center. ', {
        accepted: ['city centre'],
      }),
    ).toBe(true);

    expect(
      gradeObjectiveAnswer('organisation', {
        accepted: ['organization'],
      }),
    ).toBe(true);

    // Contractions
    expect(
      gradeObjectiveAnswer("don't", {
        accepted: ['do not'],
      }),
    ).toBe(true);

    // Case-sensitive mode
    expect(
      gradeObjectiveAnswer('nw5 2tr', {
        accepted: ['NW5 2TR'],
        caseSensitive: true,
      }),
    ).toBe(false);

    expect(
      gradeObjectiveAnswer('NW5 2TR', {
        accepted: ['NW5 2TR'],
        caseSensitive: true,
      }),
    ).toBe(true);
  });
});

describe('Phase 1 — Timezone Study Date Engine', () => {
  it('computes calendar dates accurately across UTC midnight boundaries', () => {
    // 2026-12-19T20:30:00Z is already 2026-12-20 03:30 in Asia/Bangkok (+07:00),
    // while still 2026-12-19 15:30 in America/New_York (-05:00).
    const instant = new Date('2026-12-19T20:30:00.000Z');

    const bkk = getStudyDateContext('Asia/Bangkok', instant);
    const nyc = getStudyDateContext('America/New_York', instant);

    expect(bkk.todayStr).toBe('2026-12-20');
    expect(bkk.yesterdayStr).toBe('2026-12-19');
    expect(bkk.dayBeforeYesterdayStr).toBe('2026-12-18');
    expect(getIsoWeekday(bkk.today)).toBe(7); // Sunday = 7

    expect(nyc.todayStr).toBe('2026-12-19');
    expect(diffUtcCalendarDays(bkk.today, nyc.today)).toBe(1);
  });
});

describe('Phase 1 — Guards, Exception Filter, Storage & Health Endpoint', () => {
  it('returns 200 ok from /api/health when Prisma ping succeeds and attaches x-request-id', async () => {
    const mockPrisma = {
      ping: async () => ({ ok: true, latencyMs: 1.25 }),
    } as unknown as PrismaService;

    const testApp = createApp({
      prisma: mockPrisma,
      authLookup: { findAuthContextByUserId: async () => null },
    });

    const response = await testApp.handle(new Request('http://localhost/api/health'));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBeTruthy();

    const body = (await response.json()) as { status: string; database: { connected: boolean } };
    expect(body.status).toBe('ok');
    expect(body.database.connected).toBe(true);
  });

  it('enforces auth, requirePro, roles, and rateLimit macros cleanly', async () => {
    const limiter = new SlidingWindowRateLimiter();
    const authGuard = createAuthGuard({
      async findAuthContextByUserId(userId) {
        if (userId === 'free-user') {
          return {
            user: {
              id: 'free-user',
              email: 'free@bandwise.app',
              name: 'Free Student',
              role: 'student',
              timezone: 'Asia/Bangkok',
            },
            isPro: false,
          };
        }
        return null;
      },
    });

    const testServer = new Elysia()
      .use(httpExceptionFilter)
      .use(accessJwtPlugin)
      .use(authGuard)
      .use(createRateLimitGuard(limiter))
      .get('/issue-token', async ({ accessJwt }) => ({
        token: await accessJwt.sign({
          sub: 'free-user',
          email: 'free@bandwise.app',
          role: 'student',
        }),
      }))
      .get('/me', ({ user }) => ({ id: user.id }), { auth: true })
      .get('/pro-only', () => ({ ok: true }), { requirePro: true })
      .get('/limited', () => ({ ok: true }), {
        rateLimit: { keyPrefix: 'test', max: 1, windowMs: 60_000 },
      });

    // Unauthenticated -> 401
    const unauthRes = await testServer.handle(new Request('http://localhost/me'));
    expect(unauthRes.status).toBe(401);

    // Mint valid token for free user
    const tokenRes = await testServer.handle(new Request('http://localhost/issue-token'));
    const { token } = (await tokenRes.json()) as { token: string };

    const meRes = await testServer.handle(
      new Request('http://localhost/me', {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(meRes.status).toBe(200);

    // Free user hitting Pro route -> 403
    const proRes = await testServer.handle(
      new Request('http://localhost/pro-only', {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(proRes.status).toBe(403);

    // Rate limit: 1st request 200, 2nd request 429
    const firstLimited = await testServer.handle(new Request('http://localhost/limited'));
    expect(firstLimited.status).toBe(200);
    const secondLimited = await testServer.handle(new Request('http://localhost/limited'));
    expect(secondLimited.status).toBe(429);
  });

  it('generates signed presigned audio upload URLs and rejects invalid MIME types', async () => {
    const storage = new StorageService();
    const presigned = await storage.createPresignedAudioUpload({
      userId: '11111111-1111-1111-1111-111111111111',
      attemptId: '22222222-2222-2222-2222-222222222222',
      sectionId: '33333333-3333-3333-3333-333333333333',
      contentType: 'audio/webm',
    });

    expect(presigned.method).toBe('PUT');
    expect(presigned.uploadUrl).toContain('X-Amz-Signature=');
    expect(presigned.objectKey.endsWith('.webm')).toBe(true);

    await expect(
      storage.createPresignedAudioUpload({
        userId: '11111111-1111-1111-1111-111111111111',
        attemptId: '22222222-2222-2222-2222-222222222222',
        sectionId: '33333333-3333-3333-3333-333333333333',
        contentType: 'application/pdf',
      }),
    ).rejects.toThrow();
  });
});
