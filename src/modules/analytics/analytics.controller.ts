import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import type { AnalyticsService } from './analytics.service';
import { SkillFilterSchema } from './dto/analytics.dto';

export function createAnalyticsController(service: AnalyticsService, guards: AuthGuardMacroApp) {
  return new Elysia({ name: 'analytics-controller', prefix: '/api/analytics' })
    .use(guards.authGuard)
    .get(
      '/overview',
      async ({ actor }) => {
        const result = await service.getOverview(actor);
        return { success: true, data: result };
      },
      {
        actor: true,
        detail: {
          tags: ['Analytics'],
          summary: 'Get overall & per-skill band analytics overview for User or Guest Session',
        },
      },
    )
    .get(
      '/trends',
      async ({ actor, query }) => {
        const result = await service.getTrends(actor, query.skill);
        return { success: true, data: result };
      },
      {
        actor: true,
        query: SkillFilterSchema,
        detail: {
          tags: ['Analytics'],
          summary: 'Get chronological band score progression across completed tests',
        },
      },
    )
    .get(
      '/question-types',
      async ({ actor, query }) => {
        const result = await service.getQuestionTypeAccuracy(actor, query.skill);
        return { success: true, data: result };
      },
      {
        actor: true,
        query: SkillFilterSchema,
        detail: {
          tags: ['Analytics'],
          summary: 'Get accuracy breakdown by IELTS question type (weakest first)',
        },
      },
    );
}
