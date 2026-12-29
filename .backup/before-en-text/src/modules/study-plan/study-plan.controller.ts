import { Elysia } from 'elysia';
import { z } from 'zod';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { RateLimitPresets } from '../../common/guards/rate-limit.guard';
import {
  CreateStudyTaskDtoSchema,
  ListStudyTasksQuerySchema,
  StudyHeartbeatDtoSchema,
  StudyPlanDtoSchema,
  UpdateStudyTaskDtoSchema,
  UpsertStudyGoalDtoSchema,
} from './dto/study-plan.dto';
import type { PlanService } from './plan.service';
import type { StudyPlanService } from './study-plan.service';

export function createStudyPlanController(
  service: StudyPlanService,
  plans: PlanService,
  guards: AuthGuardMacroApp,
) {
  const studyPlanRouter = new Elysia({ name: 'study-plan-controller', prefix: '/api/study-plan' })
    .use(guards.authGuard)
    .use(guards.rateLimitGuard)
    .post(
      '/plan/preview',
      async ({ body }) => ({ success: true, data: await plans.preview(body.timezone ?? '', body) }),
      {
        rateLimit: RateLimitPresets.PLAN_PREVIEW,
        body: StudyPlanDtoSchema.extend({ timezone: z.string().max(64).optional() }),
        detail: {
          tags: ['Study Plan'],
          summary: 'Calculate a study plan without saving it: hours needed, feasibility, phases and the first week',
        },
      },
    )
    .get(
      '/plan',
      async ({ user }) => ({ success: true, data: await plans.get(user.id, user.timezone) }),
      {
        auth: true,
        detail: { tags: ['Study Plan'], summary: 'Get the active study plan with progress, or null' },
      },
    )
    .post(
      '/plan',
      async ({ user, body, set }) => {
        set.status = 201;
        return { success: true, data: await plans.create(user.id, user.timezone, body) };
      },
      {
        auth: true,
        body: StudyPlanDtoSchema,
        detail: { tags: ['Study Plan'], summary: 'Create a study plan and schedule every daily task until its end' },
      },
    )
    .post(
      '/plan/replan',
      async ({ user }) => ({ success: true, data: await plans.replan(user.id, user.timezone) }),
      {
        auth: true,
        detail: { tags: ['Study Plan'], summary: 'Reschedule the rest of the active plan from today' },
      },
    )
    .get(
      '/goals/active',
      async ({ actor }) => {
        const result = await service.getProgressForActor(actor);
        return { success: true, data: result };
      },
      {
        actor: true,
        detail: {
          tags: ['Study Plan'],
          summary:
            'Get active target band score plan & recorded score gap comparison for the current User ID or Guest Session ID',
        },
      },
    )
    .post(
      '/goals',
      async ({ actor, body, set }) => {
        const result = await service.upsertGoal(actor, body);
        set.status = 201;
        return { success: true, data: result };
      },
      {
        actor: true,
        body: UpsertStudyGoalDtoSchema,
        detail: {
          tags: ['Study Plan'],
          summary:
            'Set target IELTS Band Scores (Overall, Reading, Listening, Writing, Speaking) for this User ID or Guest Session ID',
        },
      },
    )
    .get(
      '/progress',
      async ({ actor }) => {
        const result = await service.getProgressForActor(actor);
        return { success: true, data: result };
      },
      {
        actor: true,
        detail: {
          tags: ['Study Plan'],
          summary:
            'Compare recorded exam scores against planned target bands and get recommended next tests for this ID',
        },
      },
    )
    .get(
      '/tasks',
      async ({ user, query }) => {
        const tasks = await service.listTasks(user.id, user.timezone, query);
        return { success: true, data: tasks };
      },
      {
        auth: true,
        query: ListStudyTasksQuerySchema,
        detail: {
          tags: ['Study Plan'],
          summary: 'List scheduled study plan tasks',
        },
      },
    )
    .post(
      '/tasks',
      async ({ user, body, set }) => {
        const created = await service.createTask(user.id, body);
        set.status = 201;
        return { success: true, data: created };
      },
      {
        auth: true,
        body: CreateStudyTaskDtoSchema,
        detail: {
          tags: ['Study Plan'],
          summary: 'Create a custom or exam-linked study plan task',
        },
      },
    )
    .post(
      '/tasks/generate',
      async ({ user }) => {
        // A goal with a full plan keeps it: only the days ahead are laid out again.
        if (await plans.get(user.id, user.timezone)) {
          await plans.replan(user.id, user.timezone);
          return { success: true, data: await service.listTasks(user.id, user.timezone, {}) };
        }
        const tasks = await service.generateAdaptiveTasks(user.id, user.timezone);
        return { success: true, data: tasks };
      },
      {
        auth: true,
        detail: {
          tags: ['Study Plan'],
          summary: 'Generate adaptive study tasks based on target band goal and mistakes',
        },
      },
    )
    .patch(
      '/tasks/:id',
      async ({ user, params, body }) => {
        const updated = await service.updateTask(user.id, user.timezone, params.id, body);
        return { success: true, data: updated };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        body: UpdateStudyTaskDtoSchema,
        detail: {
          tags: ['Study Plan'],
          summary: 'Update study task status (pending/completed/skipped) or schedule',
        },
      },
    )
    .delete(
      '/tasks/:id',
      async ({ user, params }) => {
        const result = await service.deleteTask(user.id, params.id);
        return { success: true, data: result };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        detail: {
          tags: ['Study Plan'],
          summary: 'Delete a study plan task',
        },
      },
    )
    .post(
      '/sessions/heartbeat',
      async ({ user, body }) => {
        const result = await service.recordHeartbeat(user.id, user.timezone, body);
        return { success: true, data: result };
      },
      {
        auth: true,
        body: StudyHeartbeatDtoSchema,
        rateLimit: RateLimitPresets.HEARTBEAT,
        detail: {
          tags: ['Study Plan'],
          summary: 'Record active study timer heartbeat, update daily logs & protect streaks',
        },
      },
    )
    .get(
      '/heatmap',
      async ({ user, query }) => {
        const result = await service.getHeatmapAndStreak(
          user.id,
          user.timezone,
          query.days ?? 90,
        );
        return { success: true, data: result };
      },
      {
        auth: true,
        query: z.object({
          days: z.coerce.number().int().min(7).max(365).default(90),
        }),
        detail: {
          tags: ['Study Plan'],
          summary: 'Get daily study activity heatmap & streak statistics',
        },
      },
    );

  // Clean alias under `/api/planning` for score planning per ID
  const planningAliasRouter = new Elysia({ name: 'planning-alias-controller', prefix: '/api/planning' })
    .use(guards.authGuard)
    .get(
      '/',
      async ({ actor }) => {
        const result = await service.getProgressForActor(actor);
        return { success: true, data: result };
      },
      {
        actor: true,
        detail: {
          tags: ['Study Plan'],
          summary: 'Get target score plan, recorded exam scores, and target gap for this ID',
        },
      },
    )
    .post(
      '/',
      async ({ actor, body, set }) => {
        const result = await service.upsertGoal(actor, body);
        set.status = 201;
        return { success: true, data: result };
      },
      {
        actor: true,
        body: UpsertStudyGoalDtoSchema,
        detail: {
          tags: ['Study Plan'],
          summary: 'Create or update target band score plan for this ID (User or Guest Session)',
        },
      },
    )
    .get(
      '/progress',
      async ({ actor }) => {
        const result = await service.getProgressForActor(actor);
        return { success: true, data: result };
      },
      {
        actor: true,
        detail: {
          tags: ['Study Plan'],
          summary: 'Detailed score plan vs recorded results progress for this ID',
        },
      },
    );

  return new Elysia({ name: 'study-plan-module' })
    .use(studyPlanRouter)
    .use(planningAliasRouter);
}
