import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { openapi } from '@elysiajs/openapi';
import { z } from 'zod';
import { env } from './config/env.config';
import { createLlm } from './infra/llm';
import { createAiProviders, type AiGateway } from './lib/ai/ai-providers';
import { prismaService, type PrismaService } from './database/prisma.service';
import type { IStorageProvider } from './common/storage/storage.service';
import { httpExceptionFilter } from './common/filters/http-exception.filter';
import { loggerInterceptor } from './common/interceptors/logger.interceptor';
import { localizeResponses } from './i18n/localize';
import {
  createAuthGuard,
  PrismaAuthLookupAdapter,
  type AuthGuardMacroApp,
  type AuthLookupPort,
} from './common/guards/auth.guard';
import {
  createRateLimitGuard,
  defaultRateLimiter,
  type SlidingWindowRateLimiter,
} from './common/guards/rate-limit.guard';
import { createHealthModule } from './modules/health/health.module';
import { createAuthModule } from './modules/auth/auth.module';
import type { GoogleOAuth } from './modules/auth/google-oauth';
import { createUsersModule } from './modules/users/users.module';
import { createTestsModule } from './modules/tests/tests.module';
import { createAttemptsModule } from './modules/attempts/attempts.module';
import { createStudyPlanModule } from './modules/study-plan/study-plan.module';
import { createAnalyticsModule } from './modules/analytics/analytics.module';
import { createMistakesModule } from './modules/mistakes/mistakes.module';
import { createPlacementModule } from './modules/placement/placement.module';
import { createSkillProfileModule } from './modules/skill-profile/skill-profile.module';
import { createExamContentModule } from './modules/exam-content/exam-content.module';
import { createVocabularyModule } from './modules/vocabulary/vocabulary.module';
import { createAiGradingModule } from './modules/ai-grading/ai-grading.module';
import { createBillingModule } from './modules/billing/billing.module';
import { createAdsModule } from './modules/ads/ads.module';

export interface AppDependencies {
  prisma?: PrismaService;
  authLookup?: AuthLookupPort;
  rateLimiter?: SlidingWindowRateLimiter;
  ai?: AiGateway;
  storage?: IStorageProvider;
  recordings?: IStorageProvider;
  google?: GoogleOAuth | null;
}

export function createApp(deps: AppDependencies = {}) {
  const prisma = deps.prisma ?? prismaService;
  const authLookup = deps.authLookup ?? new PrismaAuthLookupAdapter(prisma);
  const rateLimiter = deps.rateLimiter ?? defaultRateLimiter;
  const ai = deps.ai ?? createAiProviders(createLlm());

  const authGuard = createAuthGuard(authLookup);
  const rateLimitGuard = createRateLimitGuard(rateLimiter);
  const guards: AuthGuardMacroApp = { authGuard, rateLimitGuard };

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return new Elysia({ name: 'bandwise-app' })
    .use(
      cors({
        origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Guest-Token', 'X-Lang'],
        exposeHeaders: [
          'X-Request-Id',
          'X-RateLimit-Limit',
          'X-RateLimit-Remaining',
          'Retry-After',
        ],
      }),
    )
    .use(
      openapi({
        path: '/api/docs',
        // Query strings arrive as text, so document what clients send, not the parsed output.
        mapJsonSchema: { zod: (schema: z.ZodType) => z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) },
        documentation: {
          info: {
            title: 'Bandwise API',
            version: '1.0.0',
            description:
              'Production-Grade IELTS Mock Exam, Guest Session, Mistake Bank, Score Planning & AI Grading SaaS Backend',
          },
          components: {
            securitySchemes: {
              bearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
              },
              guestTokenAuth: {
                type: 'apiKey',
                in: 'header',
                name: 'X-Guest-Token',
              },
            },
          },
          tags: [
            { name: 'Health', description: 'Service uptime & PostgreSQL readiness' },
            { name: 'Auth', description: 'Register, Login, Google, Guest Session & Refresh Token rotation' },
            { name: 'Users', description: 'User profile, target band, timezone & AI credits' },
            { name: 'Tests', description: 'IELTS Exam Bank (Reading, Writing, Listening, Speaking), ielts-web adapter & Admin CRUD' },
            { name: 'Attempts', description: 'Exam Session Engine, auto-save, answer key grading & history' },
            ...['Listening', 'Reading', 'Writing', 'Speaking'].map((skill) => ({
              name: `IELTS ${skill}`,
              description: `${skill} exam sessions under /api/ielts`,
            })),
            { name: 'IELTS Admin', description: 'Add exam papers under /api/admin/ielts' },
            { name: 'Study Plan', description: 'Per-ID Target Score Planning, adaptive tasks, heartbeat & streaks' },
            { name: 'Analytics', description: 'Band trends & accuracy by question type' },
            { name: 'Mistakes', description: 'Personal Mistake Bank' },
            { name: 'Placement', description: 'Placement test: CEFR level and estimated band' },
            { name: 'Skill Profile', description: 'Six-axis skill hexagon & weak spots' },
            { name: 'Exam Content', description: 'Content schemas, papers and import for all four skills' },
            { name: 'Vocabulary', description: 'Personal Word Vault & Spaced Repetition' },
            { name: 'AI Grading', description: 'Writing & Speaking IELTS rubric grading pipeline' },
            { name: 'Billing', description: 'Plans, subscriptions, webhooks & credit ledger' },
            { name: 'Ads', description: 'Banner ads for users without a subscription & admin CRUD' },
          ],
        },
      }),
    )
    .use(loggerInterceptor)
    .use(httpExceptionFilter)
    .use(localizeResponses)
    .use(authGuard)
    .use(rateLimitGuard)
    .use(createHealthModule(prisma))
    .use(createAuthModule(prisma, guards, deps.google))
    .use(createUsersModule(prisma, guards))
    .use(createTestsModule(prisma, guards))
    .use(createAttemptsModule(prisma, guards, ai, deps.storage, deps.recordings))
    .use(createStudyPlanModule(prisma, guards))
    .use(createAnalyticsModule(prisma, guards))
    .use(createMistakesModule(prisma, guards))
    .use(createPlacementModule(prisma, guards))
    .use(createSkillProfileModule(prisma, guards))
    .use(createExamContentModule(prisma, guards, ai, deps.storage))
    .use(createVocabularyModule(prisma, guards))
    .use(createAiGradingModule(prisma, guards, ai))
    .use(createBillingModule(prisma, guards))
    .use(createAdsModule(prisma, guards));
}

export const app = createApp();
export type App = typeof app;
