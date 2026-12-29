import { Elysia, type Cookie } from 'elysia';
import { env } from '../../config/env.config';
import { HttpException } from '../../common/exceptions/http.exception';
import { sha256Base64Url, randomBase64Url } from '../../common/utils/crypto.util';
import {
  accessJwtPlugin,
  extractGuestToken,
  type AuthGuardMacroApp,
} from '../../common/guards/auth.guard';
import { RateLimitPresets } from '../../common/guards/rate-limit.guard';
import {
  assertOwnOrigin,
  clearRefreshCookie,
  GOOGLE_COOKIE,
  readRefreshCookie,
  REFRESH_COOKIE,
  setGoogleFlow,
  setRefreshCookie,
  takeGoogleFlow,
} from './auth-cookies';
import {
  ClaimGuestSessionDtoSchema,
  CreateGuestSessionDtoSchema,
  GoogleCallbackQuerySchema,
  GoogleStartQuerySchema,
  LoginDtoSchema,
  LogoutDtoSchema,
  RefreshTokenDtoSchema,
  RegisterDtoSchema,
} from './dto/auth.dto';
import type { AuthService } from './auth.service';
import { webOrigin, type GoogleOAuth } from './google-oauth';

/** Moves the refresh token out of the response body and into its cookie. */
function withRefreshCookie<T extends { tokens: { refreshToken: string } }>(cookie: Cookie<unknown>, result: T) {
  const { refreshToken, ...tokens } = result.tokens;
  setRefreshCookie(cookie, refreshToken);
  return { ...result, tokens };
}

/** The page to return to, always on the web app itself. */
function returnUrl(returnTo: string | undefined, outcome: 'ok' | 'linked' | 'cancelled' | 'rejected' | 'failed') {
  const target = returnTo && URL.canParse(returnTo, webOrigin) ? new URL(returnTo, webOrigin) : null;
  const url = target?.origin === webOrigin ? target : new URL(webOrigin);
  url.searchParams.set('google', outcome);
  return url.href;
}

export function createAuthController(
  authService: AuthService,
  guards: AuthGuardMacroApp,
  google: GoogleOAuth | null,
) {
  return new Elysia({ name: 'auth-controller', prefix: '/api/auth' })
    .use(accessJwtPlugin)
    .use(guards.authGuard)
    .use(guards.rateLimitGuard)
    .post(
      '/register',
      async ({ body, headers, accessJwt, set, cookie }) => {
        const result = await authService.register(body, accessJwt, extractGuestToken(headers));
        set.status = 201;
        return { success: true, data: withRefreshCookie(cookie[REFRESH_COOKIE]!, result) };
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
      async ({ body, headers, accessJwt, cookie }) => {
        const result = await authService.login(body, accessJwt, extractGuestToken(headers));
        return { success: true, data: withRefreshCookie(cookie[REFRESH_COOKIE]!, result) };
      },
      {
        body: LoginDtoSchema,
        rateLimit: RateLimitPresets.AUTH,
        detail: {
          tags: ['Auth'],
          summary: 'Authenticate user with email & password: access token in the body, refresh token as an httpOnly cookie',
        },
      },
    )
    .post(
      '/refresh',
      async ({ body, headers, accessJwt, cookie }) => {
        assertOwnOrigin(headers);
        const stored = cookie[REFRESH_COOKIE]!;
        const result = await authService.refresh(body?.refreshToken ?? readRefreshCookie(stored), accessJwt);
        return { success: true, data: withRefreshCookie(stored, result) };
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
      async ({ body, headers, authUser, cookie }) => {
        assertOwnOrigin(headers);
        const stored = cookie[REFRESH_COOKIE]!;
        const refreshToken = body?.refreshToken ?? readRefreshCookie(stored);
        clearRefreshCookie(stored);
        const result = await authService.logout({ ...body, refreshToken }, authUser?.id);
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
    .get('/providers', () => ({ success: true, data: { google: google !== null } }), {
      detail: { tags: ['Auth'], summary: 'Which sign-in methods besides email and password are set up' },
    })
    .get(
      '/google',
      async ({ query, cookie, redirect }) => {
        if (!google) return redirect(returnUrl(query.returnTo, 'failed'));
        const state = randomBase64Url();
        const codeVerifier = randomBase64Url();
        setGoogleFlow(cookie[GOOGLE_COOKIE]!, {
          state,
          codeVerifier,
          returnTo: query.returnTo ?? '/',
          timezone: query.timezone,
        });
        return redirect(
          google.authorizationUrl({ state, codeChallenge: await sha256Base64Url(codeVerifier) }),
        );
      },
      {
        query: GoogleStartQuerySchema,
        rateLimit: RateLimitPresets.GOOGLE,
        detail: { tags: ['Auth'], summary: 'Open in the browser to sign in with Google' },
      },
    )
    .get(
      '/google/callback',
      async ({ query, cookie, accessJwt, redirect }) => {
        const flow = takeGoogleFlow(cookie[GOOGLE_COOKIE]!);
        if (!google || !flow || query.state !== flow.state) return redirect(returnUrl(flow?.returnTo, 'failed'));
        if (query.error || !query.code) return redirect(returnUrl(flow.returnTo, 'cancelled'));
        // A person is looking at this response, so every failure goes back to the web app.
        try {
          const profile = await google.exchange({ code: query.code, codeVerifier: flow.codeVerifier });
          const { tokens, linked } = await authService.loginWithGoogle(profile, flow.timezone, accessJwt);
          setRefreshCookie(cookie[REFRESH_COOKIE]!, tokens.refreshToken);
          return redirect(returnUrl(flow.returnTo, linked ? 'linked' : 'ok'));
        } catch (error) {
          if (error instanceof HttpException && error.errorCode === 'GOOGLE_REJECTED') {
            return redirect(returnUrl(flow.returnTo, 'rejected'));
          }
          if (env.NODE_ENV !== 'test') console.error('[GoogleLogin]', error);
          return redirect(returnUrl(flow.returnTo, 'failed'));
        }
      },
      {
        query: GoogleCallbackQuerySchema,
        rateLimit: RateLimitPresets.GOOGLE,
        detail: { tags: ['Auth'], summary: 'Where Google sends the browser back to' },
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
