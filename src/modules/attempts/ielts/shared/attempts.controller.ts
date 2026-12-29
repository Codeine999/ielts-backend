import { Elysia } from 'elysia';
import { z } from 'zod';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { resolveClientIp } from '../../../../common/utils/client-ip.util';
import { env } from '../../../../config/env.config';
import {
  ListAttemptsQuerySchema,
  SaveAttemptProgressDtoSchema,
  StartAttemptDtoSchema,
  SubmitAttemptDtoSchema,
} from './attempts.dto';
import type { AttemptsService } from './attempts.service';

export function createAttemptsController(
  attemptsService: AttemptsService,
  guards: AuthGuardMacroApp,
) {
  return new Elysia({ name: 'attempts-controller' })
    .use(guards.authGuard)
    .group('/api/attempts', (app) =>
      app
        .get(
          '/',
          async ({ actor, query }) => {
            const result = await attemptsService.listAttempts(actor, query);
            return { success: true, data: result };
          },
          {
            actor: true,
            query: ListAttemptsQuerySchema,
            detail: {
              tags: ['Attempts'],
              summary: 'List test attempts & score history for the current User ID or Guest Session ID',
            },
          },
        )
        .post(
          '/',
          async ({ actor, body, set, request, headers, server }) => {
            const clientIp = resolveClientIp({ request, headers, server }, env.TRUSTED_PROXY_HOPS);
            const created = await attemptsService.startAttempt(actor, body, clientIp);
            set.status = 201;
            return { success: true, data: created };
          },
          {
            actor: true,
            body: StartAttemptDtoSchema,
            detail: {
              tags: ['Attempts'],
              summary: 'Start a new exam attempt (supports both authenticated User and Guest Session)',
            },
          },
        )
        .get(
          '/:id',
          async ({ actor, params }) => {
            const result = await attemptsService.getAttempt(actor, params.id);
            return { success: true, data: result };
          },
          {
            actor: true,
            params: z.object({ id: z.string() }),
            detail: {
              tags: ['Attempts'],
              summary: 'Get attempt state, or full graded answer key review once submitted',
            },
          },
        )
        .patch(
          '/:id',
          async ({ actor, params, body }) => {
            const result = await attemptsService.saveProgress(actor, params.id, body);
            return { success: true, data: result };
          },
          {
            actor: true,
            params: z.object({ id: z.string() }),
            body: SaveAttemptProgressDtoSchema,
            detail: {
              tags: ['Attempts'],
              summary: 'Auto-save answers, essays, flags, option eliminations, highlights, strokes & timer',
            },
          },
        )
        .post(
          '/:id/pause',
          async ({ actor, params }) => ({
            success: true,
            data: await attemptsService.setPaused(actor, params.id, true),
          }),
          {
            actor: true,
            params: z.object({ id: z.string() }),
            detail: { tags: ['Attempts'], summary: 'Pause the clock that practice time is measured with' },
          },
        )
        .post(
          '/:id/resume',
          async ({ actor, params }) => ({
            success: true,
            data: await attemptsService.setPaused(actor, params.id, false),
          }),
          {
            actor: true,
            params: z.object({ id: z.string() }),
            detail: { tags: ['Attempts'], summary: 'Resume a paused attempt' },
          },
        )
        .post(
          '/:id/submit',
          async ({ actor, params, body }) => {
            const result = await attemptsService.submitAttempt(actor, params.id, body ?? undefined);
            return { success: true, data: result };
          },
          {
            actor: true,
            params: z.object({ id: z.string() }),
            body: SubmitAttemptDtoSchema,
            detail: {
              tags: ['Attempts'],
              summary:
                'Submit answers, compare against test answer keys, calculate IELTS Band Score & save results',
            },
          },
        )
        .delete(
          '/:id',
          async ({ actor, params }) => {
            const result = await attemptsService.deleteAttempt(actor, params.id);
            return { success: true, data: result };
          },
          {
            actor: true,
            params: z.object({ id: z.string() }),
            detail: {
              tags: ['Attempts'],
              summary: 'Soft-delete a test attempt from history',
            },
          },
        ),
    )
    .post(
      '/api/tests/:idOrSlug/submit',
      async ({ actor, params, body, set, request, headers, server }) => {
        const clientIp = resolveClientIp({ request, headers, server }, env.TRUSTED_PROXY_HOPS);
        const result = await attemptsService.directSubmitTest(
          actor,
          params.idOrSlug,
          clientIp,
          body ?? undefined,
        );
        set.status = 201;
        return { success: true, data: result };
      },
      {
        actor: true,
        params: z.object({ idOrSlug: z.string() }),
        body: SubmitAttemptDtoSchema,
        detail: {
          tags: ['Attempts', 'Tests'],
          summary:
            'One-shot submit answers for a test (User or Guest), compare against answer key & persist graded result',
        },
      },
    );
}
