import { z } from 'zod';
import { env } from '../../config/env.config';

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
}

export interface GoogleOAuth {
  authorizationUrl(input: { state: string; codeChallenge: string }): string;
  exchange(input: { code: string; codeVerifier: string }): Promise<GoogleProfile>;
}

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const ClaimsSchema = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  exp: z.number(),
  sub: z.string().min(1).max(255),
  email: z.email().max(255),
  email_verified: z.union([z.boolean(), z.stringbool()]).default(false),
  given_name: z.string().optional(),
  family_name: z.string().optional(),
  name: z.string().optional(),
});

export class GoogleOAuthClient implements GoogleOAuth {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly redirectUri: string,
  ) {}

  authorizationUrl({ state, codeChallenge }: { state: string; codeChallenge: string }): string {
    return `${AUTHORIZE_URL}?${new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })}`;
  }

  async exchange({ code, codeVerifier }: { code: string; codeVerifier: string }): Promise<GoogleProfile> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: this.redirectUri,
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { id_token?: string; error?: string } | null;
    if (!res.ok || !body?.id_token) {
      throw new Error(`Google token exchange failed: ${res.status} ${body?.error ?? 'no id_token'}`);
    }

    // The token came straight from Google over TLS, which OpenID Connect accepts in place of
    // checking its signature (Core 3.1.3.7). Who issued it, for whom and until when still count.
    const payload = Buffer.from(body.id_token.split('.')[1] ?? '', 'base64url').toString('utf8');
    const claims = ClaimsSchema.parse(JSON.parse(payload));
    if (claims.aud !== this.clientId) throw new Error('Google ID token was issued to another client');
    if (claims.exp * 1000 <= Date.now()) throw new Error('Google ID token has expired');

    return {
      sub: claims.sub,
      email: claims.email.toLowerCase(),
      emailVerified: claims.email_verified,
      firstName: (claims.given_name ?? claims.name ?? '').trim().slice(0, 100),
      lastName: (claims.family_name ?? '').trim().slice(0, 100),
    };
  }
}

/** Where the web app lives. It forwards /api here, so Google and the cookies only see this address. */
export const webOrigin = new URL(env.CORS_ORIGIN.split(',')[0]!.trim()).origin;

/** Null without credentials, and the web app then shows no Google button. */
export function createGoogleOAuth(): GoogleOAuth | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
  return new GoogleOAuthClient(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    `${webOrigin}/api/auth/google/callback`,
  );
}
