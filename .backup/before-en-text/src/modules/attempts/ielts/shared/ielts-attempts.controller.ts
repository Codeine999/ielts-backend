import { Elysia } from 'elysia';
import type { z } from 'zod';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { resolveClientIp } from '../../../../common/utils/client-ip.util';
import { env } from '../../../../config/env.config';
import type { SaveAttemptProgressDto, StartAttemptDto, SubmitAttemptDto } from './attempts.dto';
import { AttemptIdParamsSchema, ListSkillAttemptsQuerySchema, StartAttemptDtoSchema } from './ielts-attempts.dto';
import type { IeltsAttemptsService } from './ielts-attempts.service';

/** The routes every skill has. A skill's controller chains its own routes onto the result. */
export function createSkillAttemptRoutes(
  service: IeltsAttemptsService,
  guards: AuthGuardMacroApp,
  bodies: {
    save: z.ZodType<SaveAttemptProgressDto>;
    submit: z.ZodType<SubmitAttemptDto>;
    oneShot: z.ZodType<StartAttemptDto & NonNullable<SubmitAttemptDto>>;
  },
) {
  const { skill } = service;
  const detail = (summary: string) => ({ tags: [`IELTS ${skill[0]!.toUpperCase()}${skill.slice(1)}`], summary });

  // Widened to `string`: with the four skills as a union, the route types grow too large to check.
  const prefix: string = `/api/ielts/${skill}/attempts`;

  return new Elysia({ name: `ielts-${skill}-attempts`, prefix })
    .use(guards.authGuard)
    .post(
      '/',
      async ({ actor, body, set, request, headers, server }) => {
        const clientIp = resolveClientIp({ request, headers, server }, env.TRUSTED_PROXY_HOPS);
        const data = await service.start(actor, body, clientIp);
        set.status = 201;
        return { success: true, data };
      },
      { actor: true, body: StartAttemptDtoSchema, detail: detail(`Start a ${skill} exam`) },
    )
    .post(
      '/submit',
      async ({ actor, body, set, request, headers, server }) => {
        const clientIp = resolveClientIp({ request, headers, server }, env.TRUSTED_PROXY_HOPS);
        const data = await service.submitNew(actor, body, clientIp);
        set.status = 201;
        return { success: true, data };
      },
      { actor: true, body: bodies.oneShot, detail: detail('Start and submit in one request') },
    )
    .get('/', async ({ actor, query }) => ({ success: true, data: await service.list(actor, query) }), {
      actor: true,
      query: ListSkillAttemptsQuerySchema,
      detail: detail(`History of ${skill} attempts`),
    })
    .get('/:id', async ({ actor, params }) => ({ success: true, data: await service.get(actor, params.id) }), {
      actor: true,
      params: AttemptIdParamsSchema,
      detail: detail('State of an attempt, or its review once submitted'),
    })
    .patch(
      '/:id',
      async ({ actor, params, body }) => ({ success: true, data: await service.save(actor, params.id, body) }),
      { actor: true, params: AttemptIdParamsSchema, body: bodies.save, detail: detail('Auto-save') },
    )
    .post(
      '/:id/pause',
      async ({ actor, params }) => ({ success: true, data: await service.setPaused(actor, params.id, true) }),
      { actor: true, params: AttemptIdParamsSchema, detail: detail('Pause the clock') },
    )
    .post(
      '/:id/resume',
      async ({ actor, params }) => ({ success: true, data: await service.setPaused(actor, params.id, false) }),
      { actor: true, params: AttemptIdParamsSchema, detail: detail('Resume the clock') },
    )
    .post(
      '/:id/submit',
      async ({ actor, params, body }) => ({
        success: true,
        data: await service.submit(actor, params.id, body ?? undefined),
      }),
      { actor: true, params: AttemptIdParamsSchema, body: bodies.submit, detail: detail('Submit') },
    )
    .delete('/:id', async ({ actor, params }) => ({ success: true, data: await service.remove(actor, params.id) }), {
      actor: true,
      params: AttemptIdParamsSchema,
      detail: detail('Remove an attempt from history'),
    });
}
