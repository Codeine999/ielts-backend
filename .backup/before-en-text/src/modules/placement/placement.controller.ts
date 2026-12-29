import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { RateLimitPresets } from '../../common/guards/rate-limit.guard';
import { SubmitPlacementDtoSchema } from './dto/placement.dto';
import type { PlacementService } from './placement.service';

export function createPlacementController(service: PlacementService, guards: AuthGuardMacroApp) {
  return new Elysia({ name: 'placement-controller', prefix: '/api/placement' })
    .use(guards.authGuard)
    .use(guards.rateLimitGuard)
    .get('/test', () => ({ success: true, data: service.getPaper() }), {
      detail: { tags: ['Placement'], summary: 'Get the placement test, without answers' },
    })
    .post(
      '/attempts',
      async ({ actor, body, set }) => {
        const result = await service.submit(actor, body);
        set.status = 201;
        return { success: true, data: result };
      },
      {
        actor: true,
        body: SubmitPlacementDtoSchema,
        rateLimit: RateLimitPresets.PLACEMENT_SUBMIT,
        detail: { tags: ['Placement'], summary: 'Score the answers and save the CEFR level for a User or Guest' },
      },
    )
    .get('/attempts/latest', async ({ actor }) => ({ success: true, data: await service.getLatest(actor) }), {
      actor: true,
      detail: { tags: ['Placement'], summary: 'Latest placement result with item review, or null' },
    });
}
