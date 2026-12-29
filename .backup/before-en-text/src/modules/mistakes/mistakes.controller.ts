import { Elysia } from 'elysia';
import { z } from 'zod';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import type { MistakesService } from './mistakes.service';
import { ListMistakesQuerySchema, UpdateMistakeDtoSchema } from './dto/mistakes.dto';

export function createMistakesController(service: MistakesService, guards: AuthGuardMacroApp) {
  return new Elysia({ name: 'mistakes-controller', prefix: '/api/mistakes' })
    .use(guards.authGuard)
    .get(
      '/',
      async ({ user, query }) => {
        const result = await service.listMistakes(user.id, query);
        return { success: true, data: result };
      },
      {
        auth: true,
        query: ListMistakesQuerySchema,
        detail: {
          tags: ['Mistakes'],
          summary: 'List personal Mistake Bank entries with answer keys & explanations',
        },
      },
    )
    .patch(
      '/:id',
      async ({ user, params, body }) => {
        const result = await service.updateMistake(user.id, params.id, body);
        return { success: true, data: result };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        body: UpdateMistakeDtoSchema,
        detail: {
          tags: ['Mistakes'],
          summary: 'Update mistake review status (unreviewed/practicing/mastered) or note',
        },
      },
    )
    .delete(
      '/:id',
      async ({ user, params }) => {
        const result = await service.deleteMistake(user.id, params.id);
        return { success: true, data: result };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        detail: {
          tags: ['Mistakes'],
          summary: 'Delete an entry from Mistake Bank',
        },
      },
    );
}
