import { Elysia } from 'elysia';
import {
  accessJwtPlugin,
  extractGuestToken,
  type AuthGuardMacroApp,
} from '../../common/guards/auth.guard';
import { RateLimitPresets } from '../../common/guards/rate-limit.guard';
import {
  ClaimGuestSessionDtoSchema,
  CreateGuestSessionDtoSchema,
  LoginDtoSchema,
  LogoutDtoSchema,
  RefreshTokenDtoSchema,
  RegisterDtoSchema,
} from './dto/auth.dto';
import type { AuthService } from './auth.service';

export function createAuthController(
  authService: AuthService,
  guards: AuthGuardMacroApp,
) {
  return new Elysia({ name: 'auth-controller', prefix: '/api/auth' })
    .use(accessJwtPlugin)
    .use(guards.authGuard)
    .use(guards.rateLimitGuard)
    .post(
      '/register',
      async ({ body, headers, accessJwt, set }) => {
        const result = await authService.register(body, accessJwt, extractGuestToken(headers));
        set.status = 201;
        return { success: true, data: result };
      },
      {
        body: RegisterDtoSchema,
        rateLimit: RateLimitPresets.AUTH,
        detail: {
          tags: ['Auth'],
          summary:
            'Register a new user with email, password, firstName, lastName, country, and phone',
        },
      },
    )
    .post(
      '/login',
      async ({ body, headers, accessJwt }) => {
        const result = await authService.login(body, accessJwt, extractGuestToken(headers));
        return { success: true, data: result };
      },
      {
        body: LoginDtoSchema,
        rateLimit: RateLimitPresets.AUTH,
        detail: {
          tags: ['Auth'],
          summary: 'Authenticate user with email & password and issue JWT + refresh token',
        },
      },
    )
    .post(
      '/refresh',
      async ({ body, accessJwt }) => {
        const result = await authService.refresh(body, accessJwt);
        return { success: true, data: result };
      },
      {
        body: RefreshTokenDtoSchema,
        rateLimit: RateLimitPresets.AUTH,
        detail: {
          tags: ['Auth'],
          summary: 'Rotate refresh token and issue a fresh access token',
        },
      },
    )
    .post(
      '/logout',
      async ({ body, authUser }) => {
        const result = await authService.logout(body, authUser?.id);
        return { success: true, data: result };
      },
      {
        body: LogoutDtoSchema,
        detail: {
          tags: ['Auth'],
          summary: 'Revoke refresh token session(s)',
        },
      },
    )
    .get(
      '/me',
      async ({ user }) => {
        const result = await authService.getMe(user.id);
        return { success: true, data: result };
      },
      {
        auth: true,
        detail: {
          tags: ['Auth'],
          summary: 'Get currently authenticated user context',
        },
      },
    )
    .post(
      '/guest',
      async ({ body, set }) => {
        const result = await authService.createGuestSession(body ?? undefined);
        set.status = 201;
        return { success: true, data: result };
      },
      {
        body: CreateGuestSessionDtoSchema,
        detail: {
          tags: ['Auth'],
          summary: 'Create a Guest Session token to take tests and set target score plans without logging in',
        },
      },
    )
    .get(
      '/guest',
      async ({ headers }) => {
        const result = await authService.getGuestSession(extractGuestToken(headers));
        return { success: true, data: result };
      },
      {
        detail: {
          tags: ['Auth'],
          summary: 'Inspect current Guest Session using X-Guest-Token header',
        },
      },
    )
    .post(
      '/guest/claim',
      async ({ body, headers, user }) => {
        const rawToken = body.guestToken ?? extractGuestToken(headers);
        const result = await authService.claimGuestSession(user.id, rawToken);
        return { success: true, data: result };
      },
      {
        auth: true,
        body: ClaimGuestSessionDtoSchema,
        detail: {
          tags: ['Auth'],
          summary: 'Claim a Guest Session and merge its test attempts & score plan into the logged-in user',
        },
      },
    );
}
