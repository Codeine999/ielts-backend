import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { UnauthorizedException } from '../../common/exceptions/http.exception';
import { AdIdParamsSchema, CreateAdDtoSchema, UpdateAdDtoSchema } from './dto/ads.dto';
import type { AdsService } from './ads.service';

export function createAdsController(service: AdsService, guards: AuthGuardMacroApp) {
  const publicRouter = new Elysia({ name: 'ads-controller', prefix: '/api/ads' })
    .use(guards.authGuard)
    .get(
      '/',
      async ({ isPro, authTokenError, set }) => {
        // An expired token must not turn a subscriber into a visitor: answer 401 so the client refreshes.
        if (authTokenError) throw new UnauthorizedException('Invalid or expired access token');
        set.headers['cache-control'] = 'private, no-store';
        return { success: true, data: { ad: await service.pickAd(isPro) } };
      },
      {
        detail: {
          tags: ['Ads'],
          summary: 'Get one ad to show. Returns null for subscribers (Bearer token optional)',
        },
      },
    );

  const adminRouter = new Elysia({ name: 'admin-ads-controller', prefix: '/api/admin/ads' })
    .use(guards.authGuard)
    .get('/', async () => ({ success: true, data: await service.list() }), {
      roles: ['admin'],
      detail: { tags: ['Ads'], summary: 'List all ads (admin)' },
    })
    .post(
      '/',
      async ({ body, set }) => {
        const ad = await service.create(body);
        set.status = 201;
        return { success: true, data: ad };
      },
      { roles: ['admin'], body: CreateAdDtoSchema, detail: { tags: ['Ads'], summary: 'Create an ad (admin)' } },
    )
    .patch('/:id', async ({ params, body }) => ({ success: true, data: await service.update(params.id, body) }), {
      roles: ['admin'],
      params: AdIdParamsSchema,
      body: UpdateAdDtoSchema,
      detail: { tags: ['Ads'], summary: 'Update or switch off an ad (admin)' },
    })
    .delete('/:id', async ({ params }) => ({ success: true, data: await service.remove(params.id) }), {
      roles: ['admin'],
      params: AdIdParamsSchema,
      detail: { tags: ['Ads'], summary: 'Delete an ad (admin)' },
    });

  return new Elysia({ name: 'ads-routes' }).use(publicRouter).use(adminRouter);
}
