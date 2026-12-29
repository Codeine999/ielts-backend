import type { Cookie } from 'elysia';
import { z } from 'zod';
import { env } from '../../config/env.config';
import { ForbiddenException } from '../../common/exceptions/http.exception';

export const REFRESH_COOKIE = 'bw_refresh';
export const GOOGLE_COOKIE = 'bw_google';

type CookieValue = Cookie<unknown>;

/** Lax: sent when Google sends the browser back to us, but not with a POST from another site. */
const options = (path: string, maxAge: number) =>
  ({ path, maxAge, httpOnly: true, sameSite: 'lax', secure: env.NODE_ENV === 'production' }) as const;

/** The refresh token stays out of reach of scripts on the page. */
export const setRefreshCookie = (cookie: CookieValue, token: string) =>
  cookie.set({ value: token, ...options('/api/auth', env.REFRESH_TOKEN_TTL_DAYS * 86_400) });

export const clearRefreshCookie = (cookie: CookieValue) =>
  cookie.set({ value: '', ...options('/api/auth', 0) });

export const readRefreshCookie = (cookie: CookieValue): string | undefined =>
  typeof cookie.value === 'string' && cookie.value ? cookie.value : undefined;

/** What has to survive the trip to Google and back. */
const GoogleFlowSchema = z.object({
  state: z.string().min(32),
  codeVerifier: z.string().min(43),
  returnTo: z.string(),
  timezone: z.string().optional(),
});
export type GoogleFlow = z.infer<typeof GoogleFlowSchema>;

export const setGoogleFlow = (cookie: CookieValue, flow: GoogleFlow) =>
  cookie.set({
    value: Buffer.from(JSON.stringify(flow)).toString('base64url'),
    ...options('/api/auth/google', 600),
  });

/** Reads the flow and ends it: one trip to Google gives one attempt. */
export function takeGoogleFlow(cookie: CookieValue): GoogleFlow | null {
  const raw = cookie.value;
  cookie.set({ value: '', ...options('/api/auth/google', 0) });
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return GoogleFlowSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch {
    return null;
  }
}

/**
 * Browsers attach the refresh cookie by themselves, so check which page is asking. Requests that
 * come through the web app carry its host in X-Forwarded-Host, which a page elsewhere cannot set.
 */
export function assertOwnOrigin(headers: Record<string, string | undefined>): void {
  const { origin } = headers;
  if (!origin) return;
  if (env.CORS_ORIGIN.split(',').some((allowed) => allowed.trim() === origin)) return;
  if (URL.canParse(origin) && new URL(origin).host === headers['x-forwarded-host']) return;
  throw new ForbiddenException('Request came from another site', undefined, 'CROSS_SITE_REQUEST');
}
