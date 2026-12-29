import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { ChangePasswordDtoSchema, UpdateProfileDtoSchema } from './dto/users.dto';
import type { UsersService } from './users.service';

export function createUsersController(usersService: UsersService, guards: AuthGuardMacroApp) {
  return new Elysia({ name: 'users-controller', prefix: '/api/users' })
    .use(guards.authGuard)
    .get(
      '/me',
      async ({ user }) => {
        const profile = await usersService.getMyProfile(user.id);
        return { success: true, data: profile };
      },
      {
        auth: true,
        detail: {
          tags: ['Users'],
          summary: 'Get authenticated user profile, target band, credits, streak & counts',
        },
      },
    )
    .get(
      '/me/stats',
      async ({ user }) => ({ success: true, data: await usersService.getStats(user.id, user.timezone) }),
      {
        auth: true,
        detail: { tags: ['Users'], summary: 'Streak, total practice time and days left to the goal' },
      },
    )
    .post(
      '/me/check-in',
      async ({ user }) => ({ success: true, data: await usersService.checkIn(user.id, user.timezone) }),
      {
        auth: true,
        detail: { tags: ['Users'], summary: "Record today's visit and return the updated stats" },
      },
    )
    .patch(
      '/me',
      async ({ user, body }) => {
        const updated = await usersService.updateMyProfile(user.id, body);
        return { success: true, data: updated };
      },
      {
        auth: true,
        body: UpdateProfileDtoSchema,
        detail: {
          tags: ['Users'],
          summary: 'Update user profile (firstName, lastName, country, phone, module, targetBand, timezone)',
        },
      },
    )
    .post(
      '/me/change-password',
      async ({ user, body }) => {
        const result = await usersService.changePassword(user.id, body);
        return { success: true, data: result };
      },
      {
        auth: true,
        body: ChangePasswordDtoSchema,
        detail: {
          tags: ['Users'],
          summary: 'Change user password and invalidate existing refresh tokens',
        },
      },
    );
}
