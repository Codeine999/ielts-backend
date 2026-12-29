import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { prismaService } from '../src/database/prisma.service';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { hmacSha256Hex } from '../src/common/utils/crypto.util';
import { env } from '../src/config/env.config';

let dbConnected = false;
const app = createApp({
  prisma: prismaService,
  rateLimiter: new SlidingWindowRateLimiter(),
});

async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    token?: string;
    guestToken?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<{ status: number; json: T; res: Response }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.guestToken ? { 'X-Guest-Token': options.guestToken } : {}),
    ...(options.headers ?? {}),
  };

  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    }),
  );

  const json = (await res.json()) as T;
  return { status: res.status, json, res };
}

beforeAll(async () => {
  const ping = await prismaService.ping();
  dbConnected = ping.ok;
});

afterAll(async () => {
  await prismaService.onModuleDestroy();
});

describe('E2E — Full Bandwise IELTS Backend Features against PostgreSQL', () => {
  it('supports Guest Session exam flow, Score Planning per Guest ID, answer comparison grading, and subsequent User Registration + Guest Claim', async () => {
    if (!dbConnected) return;

    // 1. Create Guest Session
    const guestRes = await apiRequest('/api/auth/guest', {
      method: 'POST',
      body: {
        testModule: 'general_training',
        timezone: 'Asia/Bangkok',
      },
    });
    expect(guestRes.status).toBe(201);
    const guestToken = guestRes.json.data.guestSession.guestToken as string;
    const guestSessionId = guestRes.json.data.guestSession.id as string;
    expect(guestToken.startsWith('bw_guest_')).toBe(true);

    // 2. Guest sets Target Band Score Plan for their Guest ID
    const planRes = await apiRequest('/api/planning', {
      method: 'POST',
      guestToken,
      body: {
        testModule: 'general_training',
        targetOverallBand: 7.0,
        targetReadingBand: 7.5,
        targetListeningBand: 7.0,
        targetWritingBand: 6.5,
      },
    });
    expect(planRes.status).toBe(201);
    expect(planRes.json.data.goal.ownerId).toBe(guestSessionId);
    expect(planRes.json.data.goal.targetReadingBand).toBe(7.5);

    // 3. Verify ielts-web Reading tests are in DB & answer keys are hidden before submission
    const indexRes = await apiRequest('/api/tests/index.json');
    expect(indexRes.status).toBe(200);
    expect(Array.isArray(indexRes.json)).toBe(true);
    expect(indexRes.json.some((t: any) => t.id === 'full-1')).toBe(true);

    const publicTestRes = await apiRequest('/api/tests/full-1');
    expect(publicTestRes.status).toBe(200);
    expect(publicTestRes.json.data.totalQuestions).toBe(40);
    expect(publicTestRes.json.data.sections.length).toBe(3);
    expect(publicTestRes.json.data.sections[0].passages.length).toBe(4); // Text A, B, C, D from ielts-web!
    const firstPublicQ = publicTestRes.json.data.sections[0].questionGroups[0].questions[0];
    expect(firstPublicQ.answerKey).toBeUndefined();
    expect(firstPublicQ.teach).toBeUndefined();

    // 4. Guest starts attempt on full-1, auto-saves, and submits answers to compare with answerKey
    const startRes = await apiRequest('/api/attempts', {
      method: 'POST',
      guestToken,
      body: {
        testId: 'full-1',
        isTimed: true,
      },
    });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.json.data.id as string;

    // Auto-save highlights, crossed options, flags, and partial answers
    const patchRes = await apiRequest(`/api/attempts/${attemptId}`, {
      method: 'PATCH',
      guestToken,
      body: {
        answersMap: {
          '1': 'D', // Correct (padlock)
          '2': 'B', // Correct (aged 65 or over)
          '3': 'A', // Correct (capped at eight pupils)
          '4': 'C', // Intentional wrong answer (correct is B)
        },
        flags: [4],
        crossedMap: { '1': ['A', 'B'] },
        highlights: { '0.3.0': [[10, 35]] },
        timeSpentSeconds: 1800,
      },
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.json.data.answeredCount).toBe(4);

    // Submit attempt and verify server-side answer comparison + saved result
    const submitRes = await apiRequest(`/api/attempts/${attemptId}/submit`, {
      method: 'POST',
      guestToken,
      body: {
        answersMap: {
          '5': 'C', // Correct
          '6': 'D', // Correct
          '7': 'FALSE', // Correct
          '11': '25%', // Multi-answer accepted variant for "a quarter"!
        },
        timeSpentSeconds: 2400,
      },
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.json.data.status).toBe('graded');
    expect(submitRes.json.data.correctCount).toBe(7);
    expect(submitRes.json.data.bandScore).toBeGreaterThanOrEqual(2.5);
    expect(submitRes.json.data.questionReviews.length).toBe(40);
    // Answer key & teach evidence are now revealed!
    const q1Review = submitRes.json.data.questionReviews.find((q: any) => q.questionNumber === 1);
    expect(q1Review.isCorrect).toBe(true);
    expect(q1Review.acceptedAnswers).toContain('D');
    expect(q1Review.teach.evidence.quote).toContain('padlock');
    // Goal comparison attached for Guest ID
    expect(submitRes.json.data.goalProgress.targetSkillBand).toBe(7.5);

    // 5. Verify Guest ID Planning Progress records the submitted result
    const guestProgressRes = await apiRequest('/api/planning/progress', {
      guestToken,
    });
    expect(guestProgressRes.status).toBe(200);
    expect(guestProgressRes.json.data.overall.totalCompletedAttempts).toBe(1);
    expect(guestProgressRes.json.data.recentResults[0].attemptId).toBe(attemptId);

    // 6. Register a new User using email, password, firstName, lastName, county (country), phone AND claim Guest Session!
    const uniqueEmail = `user_${Date.now()}@bandwise.app`;
    const regRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      guestToken,
      body: {
        email: uniqueEmail,
        password: 'SecurePassword123!',
        firstName: 'Kittipong',
        lastName: 'Chaiyaporn',
        county: 'Thailand',
        phone: '+66855554444',
        testModule: 'academic',
      },
    });
    expect(regRes.status).toBe(201);
    expect(regRes.json.data.user.firstName).toBe('Kittipong');
    expect(regRes.json.data.user.lastName).toBe('Chaiyaporn');
    expect(regRes.json.data.user.country).toBe('Thailand');
    expect(regRes.json.data.user.phone).toBe('+66855554444');
    expect(regRes.json.data.guestClaim.claimed).toBe(true);
    expect(regRes.json.data.guestClaim.migratedAttempts).toBe(1);

    const userAccessToken = regRes.json.data.tokens.accessToken as string;
    expect(regRes.json.data.tokens.refreshToken).toBeUndefined();
    const userRefreshToken = /bw_refresh=([^;]+)/.exec(regRes.res.headers.get('set-cookie') ?? '')![1]!;

    // 7. Refresh token rotation & Login verification
    const refreshRes = await apiRequest('/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: userRefreshToken },
    });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.json.data.tokens.accessToken).toBeTruthy();

    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: {
        email: uniqueEmail,
        password: 'SecurePassword123!',
      },
    });
    expect(loginRes.status).toBe(200);

    // 8. Verify claimed attempt & Mistake Bank populated for the new User ID
    const mistakesRes = await apiRequest('/api/mistakes', {
      token: userAccessToken,
    });
    expect(mistakesRes.status).toBe(200);
    expect(mistakesRes.json.data.pagination.total).toBeGreaterThan(0);

    // 9. User sets their own Academic Target Band Score Plan, submits Academic Listening & General/Academic Writing, and checks recorded results!
    const userPlanRes = await apiRequest('/api/study-plan/goals', {
      method: 'POST',
      token: userAccessToken,
      body: {
        testModule: 'academic',
        targetOverallBand: 7.5,
        targetReadingBand: 8.0,
        targetListeningBand: 7.5,
        targetWritingBand: 7.0,
        dailyTargetMinutes: 40,
      },
    });
    expect(userPlanRes.status).toBe(201);
    expect(userPlanRes.json.data.generatedTasksCount).toBeGreaterThan(0);

    // Direct submit Academic Listening test
    const listeningSubmit = await apiRequest('/api/tests/academic-listening-mock-1/submit', {
      method: 'POST',
      token: userAccessToken,
      body: {
        answersMap: {
          '1': 'Cedar',
          '2': 'vegetarian',
          '3': 'NW5 2TR',
          '4': 'B',
          '5': 'A',
          '6': '48',
          '7': 'glass',
          '8': 'oak',
          '9': 'wax',
          '10': 'shrinkage',
        },
        timeSpentSeconds: 1500,
      },
    });
    expect(listeningSubmit.status).toBe(201);
    expect(listeningSubmit.json.data.correctCount).toBe(10);
    expect(listeningSubmit.json.data.bandScore).toBe(9.0);
    expect(listeningSubmit.json.data.listeningTranscripts.length).toBe(4);

    // Direct submit General Training Writing test (Task 1 Formal Letter + Task 2 Essay)
    const writingSubmit = await apiRequest('/api/tests/gt-writing-mock-1/submit', {
      method: 'POST',
      token: userAccessToken,
      body: {
        essays: [
          {
            sectionNumber: 1,
            essayText: `Dear Sir or Madam,

I am writing as a resident of Meadowbrook to express concern over the recent cuts to the Route 42 evening bus timetable. I commute on this bus route four evenings each week after hospital shifts.

Because the last bus now departs early, shift workers, students, and elderly residents face costly taxi rides or unsafe walks. Furthermore, community access has declined markedly.

I suggest introducing an hourly shuttle service between 19:30 and 22:30 connected to arriving trains at Central Station.

Yours faithfully,
Kittipong Chaiyaporn`,
          },
          {
            sectionNumber: 2,
            essayText: `In many cities, households discard large volumes of edible food each week. This issue is primarily caused by aggressive bulk supermarket promotions, confusing expiry labels, and long urban working hours that disrupt home cooking.

However, practical solutions exist for both retailers and families. Supermarkets should sell loose produce by weight instead of oversized multi-buy packs, clarify best-before dates versus food-safety deadlines, and discount items approaching expiry. Meanwhile, households can plan weekly meals, write disciplined shopping lists, and freeze leftover portions.

In conclusion, coordinated action between supermarkets and families can significantly reduce urban food waste.`,
          },
        ],
        timeSpentSeconds: 3200,
      },
    });
    expect(writingSubmit.status).toBe(201);
    // Submitting calls no grader, so the attempt waits for its two tasks to be graded
    expect(writingSubmit.json.data.status).toBe('submitted');
    expect(writingSubmit.json.data.bandScore).toBeNull();
    const writingId = writingSubmit.json.data.id as string;
    for (const task of writingSubmit.json.data.submissions) {
      const gradeRes = await apiRequest('/api/ai-grading/writing', {
        method: 'POST',
        token: userAccessToken,
        body: { attemptId: writingId, sectionId: task.sectionId },
      });
      expect(gradeRes.status).toBe(200);
    }
    const writingResult = await apiRequest(`/api/attempts/${writingId}`, { token: userAccessToken });
    expect(writingResult.json.data.status).toBe('graded');
    expect(writingResult.json.data.bandScore).toBeGreaterThanOrEqual(5.0);
    expect(writingSubmit.json.data.submissions.length).toBe(2);
    expect(writingSubmit.json.data.submissions[0].answerKey.sampleAnswer).toContain(
      'Dear Sir or Madam',
    );

    // Verify User ID progress reflects Reading + Listening + Writing recorded results!
    const finalProgress = await apiRequest('/api/study-plan/progress', {
      token: userAccessToken,
    });
    expect(finalProgress.status).toBe(200);
    expect(finalProgress.json.data.skills.listening.bestBand).toBe(9.0);
    expect(finalProgress.json.data.skills.listening.isTargetMet).toBe(true);
    expect(finalProgress.json.data.skills.writing.attemptsCount).toBe(1);

    // 10. Heartbeat, Vocabulary SRS & Billing webhook checks
    const hbRes = await apiRequest('/api/study-plan/sessions/heartbeat', {
      method: 'POST',
      token: userAccessToken,
      body: {
        activityType: 'reading_review',
        skill: 'reading',
        elapsedSeconds: 60,
      },
    });
    expect(hbRes.status).toBe(200);

    const vocabRes = await apiRequest('/api/vocabulary', {
      method: 'POST',
      token: userAccessToken,
      body: {
        word: 'resilience',
        partOfSpeech: 'noun',
        meaning: 'Capacity to recover quickly from difficulties',
      },
    });
    expect(vocabRes.status).toBe(201);

    const reviewRes = await apiRequest(`/api/vocabulary/${vocabRes.json.data.id}/review`, {
      method: 'POST',
      token: userAccessToken,
      body: { rating: 'good' },
    });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.json.data.masteryLevel).toBe(1);

    // Webhook signature test
    const webhookBody = JSON.stringify({
      provider: 'stripe',
      providerPaymentId: `pay_test_${Date.now()}`,
      userId: regRes.json.data.user.id,
      planCode: 'credits_15_pack',
      status: 'succeeded',
    });
    const sig = await hmacSha256Hex(env.BILLING_WEBHOOK_SECRET, webhookBody);
    const webhookRes = await app.handle(
      new Request('http://localhost/api/billing/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': sig,
        },
        body: webhookBody,
      }),
    );
    expect(webhookRes.status).toBe(200);

    // Student cannot call Admin CRUD -> 403
    const forbiddenAdminRes = await apiRequest('/api/admin/tests', {
      token: userAccessToken,
    });
    expect(forbiddenAdminRes.status).toBe(403);
  });

  it('allows Admin full CRUD over Reading, Writing, and Listening tests (Academic & General Training)', async () => {
    if (!dbConnected) return;

    const adminLogin = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'admin@bandwise.app',
        password: 'Bandwise123!',
      },
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.json.data.tokens.accessToken as string;

    const tempSlug = `admin-crud-reading-${Date.now()}`;

    // CREATE
    const createRes = await apiRequest('/api/admin/tests', {
      method: 'POST',
      token: adminToken,
      body: {
        slug: tempSlug,
        title: 'Admin Created Academic Reading Test',
        skill: 'reading',
        module: 'academic',
        format: 'single_section',
        difficulty: 'hard',
        durationSeconds: 1200,
        isPremium: false,
        isPublished: false,
        sections: [
          {
            sectionNumber: 1,
            partKey: 'P1',
            title: 'Passage 1',
            subtitle: 'Questions 1–2',
            passages: [
              {
                title: 'Geothermal District Heating',
                paragraphs: [
                  {
                    id: 'A',
                    text: 'Reykjavik heats over ninety percent of its buildings using geothermal boreholes.',
                  },
                ],
              },
            ],
            questionGroups: [
              {
                kind: 'tfng',
                title: 'Question 1',
                instruction: 'Choose TRUE, FALSE or NOT GIVEN.',
                questions: [
                  {
                    questionNumber: 1,
                    prompt: 'More than ninety percent of Reykjavik buildings use geothermal heat.',
                    answer: 'TRUE',
                  },
                ],
              },
              {
                kind: 'input',
                title: 'Question 2',
                instruction: 'Choose ONE WORD ONLY.',
                questions: [
                  {
                    questionNumber: 2,
                    prompt: 'Heat is extracted via geothermal ___.',
                    answerKey: { accepted: ['boreholes'] },
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(createRes.status).toBe(201);
    const createdTestId = createRes.json.data.id as string;
    expect(createRes.json.data.totalQuestions).toBe(2);

    // READ (Admin sees answer keys even when unpublished)
    const getAdminRes = await apiRequest(`/api/admin/tests/${createdTestId}`, {
      token: adminToken,
    });
    expect(getAdminRes.status).toBe(200);
    expect(getAdminRes.json.data.sections[0].questions[1].answerKey.accepted).toContain(
      'boreholes',
    );

    // PATCH (Publish test)
    const patchRes = await apiRequest(`/api/admin/tests/${createdTestId}`, {
      method: 'PATCH',
      token: adminToken,
      body: {
        isPublished: true,
        title: 'Admin Published Academic Reading Test',
      },
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.json.data.isPublished).toBe(true);

    // PUT (Full graph update)
    const putRes = await apiRequest(`/api/admin/tests/${createdTestId}`, {
      method: 'PUT',
      token: adminToken,
      body: {
        slug: tempSlug,
        title: 'Admin Replaced Academic Reading Test',
        skill: 'reading',
        module: 'academic',
        format: 'single_section',
        difficulty: 'medium',
        durationSeconds: 1200,
        isPublished: true,
        sections: [
          {
            sectionNumber: 1,
            partKey: 'P1',
            title: 'Updated Passage 1',
            passages: [
              {
                title: 'Updated Geothermal Passage',
                paragraphs: [{ id: 'A', text: 'Updated text with boreholes and turbines.' }],
              },
            ],
            questionGroups: [
              {
                kind: 'input',
                title: 'Question 1',
                instruction: 'Choose ONE WORD ONLY.',
                questions: [
                  {
                    questionNumber: 1,
                    prompt: 'Updated text mentions boreholes and ___.',
                    answerKey: { accepted: ['turbines'] },
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(putRes.status).toBe(200);
    expect(putRes.json.data.totalQuestions).toBe(1);

    // DELETE
    const deleteRes = await apiRequest(`/api/admin/tests/${createdTestId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.json.data.deleted).toBe(true);

    const afterDeleteRes = await apiRequest(`/api/admin/tests/${createdTestId}`, {
      token: adminToken,
    });
    expect(afterDeleteRes.status).toBe(404);
  });
});
