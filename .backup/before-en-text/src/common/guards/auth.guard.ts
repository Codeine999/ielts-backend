import { Elysia } from 'elysia';
import { jwt } from '@elysiajs/jwt';
import type { IeltsModule, UserRole } from '../../generated/prisma/client';
import { env } from '../../config/env.config';
import type { PrismaService } from '../../database/prisma.service';
import { ForbiddenException, UnauthorizedException } from '../exceptions/http.exception';
import { sha256Hex } from '../utils/crypto.util';
import type { createRateLimitGuard } from './rate-limit.guard';

export interface AuthGuardMacroApp {
  authGuard: ReturnType<typeof createAuthGuard>;
  rateLimitGuard: ReturnType<typeof createRateLimitGuard>;
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  firstName?: string;
  lastName?: string;
  country?: string | null;
  phone?: string | null;
  role: UserRole;
  timezone: string;
}

export interface AuthGuestSession {
  id: string;
  testModule: IeltsModule;
  timezone: string;
  claimedByUserId: string | null;
  expiresAt: Date;
}

export type RequestActor =
  | {
      type: 'user';
      userId: string;
      guestSessionId: null;
      user: AuthUser;
      guestSession: null;
      isPro: boolean;
      timezone: string;
    }
  | {
      type: 'guest';
      userId: null;
      guestSessionId: string;
      user: null;
      guestSession: AuthGuestSession;
      isPro: false;
      timezone: string;
    };

export interface AuthLookupPort {
  findAuthContextByUserId(userId: string): Promise<{
    user: AuthUser;
    isPro: boolean;
  } | null>;
  findGuestSessionByTokenHash?(tokenHash: string): Promise<AuthGuestSession | null>;
}

export class PrismaAuthLookupAdapter implements AuthLookupPort {
  constructor(private readonly prisma: PrismaService) {}

  async findAuthContextByUserId(
    userId: string,
  ): Promise<{ user: AuthUser; isPro: boolean } | null> {
    const now = new Date();
    const record = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        country: true,
        phone: true,
        role: true,
        profile: {
          select: {
            timezone: true,
          },
        },
        subscriptions: {
          where: {
            status: 'active',
            currentPeriodEnd: { gt: now },
          },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (!record) return null;

    return {
      user: {
        id: record.id,
        email: record.email,
        name: record.name,
        firstName: record.firstName,
        lastName: record.lastName,
        country: record.country,
        phone: record.phone,
        role: record.role,
        timezone: record.profile?.timezone ?? 'Asia/Bangkok',
      },
      isPro: record.role === 'admin' || record.subscriptions.length > 0,
    };
  }

  async findGuestSessionByTokenHash(tokenHash: string): Promise<AuthGuestSession | null> {
    const now = new Date();
    const session = await this.prisma.guestSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        testModule: true,
        timezone: true,
        claimedByUserId: true,
        expiresAt: true,
      },
    });

    if (!session || session.expiresAt <= now) {
      return null;
    }

    return session;
  }
}

export const accessJwtPlugin = new Elysia({ name: 'access-jwt-plugin' }).use(
  jwt({
    name: 'accessJwt',
    secret: env.JWT_ACCESS_SECRET,
    exp: env.JWT_ACCESS_EXPIRES_IN,
  }),
);

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader) return null;
  const [scheme, token] = authorizationHeader.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token;
}

export function extractGuestToken(headers: Record<string, string | undefined>): string | null {
  const raw = headers['x-guest-token']?.trim();
  return raw && raw.length >= 16 ? raw : null;
}

export function createAuthGuard(lookup: AuthLookupPort) {
  return new Elysia({ name: 'auth-guard' })
    .use(accessJwtPlugin)
    .derive({ as: 'global' }, async ({ headers, accessJwt }) => {
      const rawAuth = headers.authorization;
      const token = extractBearerToken(rawAuth);
      const rawGuestToken = extractGuestToken(headers);

      let authUser: AuthUser | null = null;
      let isPro = false;
      let authTokenError: 'MALFORMED_HEADER' | 'INVALID_OR_EXPIRED_TOKEN' | 'USER_NOT_FOUND' | null =
        null;

      if (token) {
        const verified = await accessJwt.verify(token);
        if (!verified || typeof verified !== 'object' || typeof verified.sub !== 'string') {
          authTokenError = 'INVALID_OR_EXPIRED_TOKEN';
        } else {
          const context = await lookup.findAuthContextByUserId(verified.sub);
          if (!context) {
            authTokenError = 'USER_NOT_FOUND';
          } else {
            authUser = context.user;
            isPro = context.isPro;
          }
        }
      } else if (rawAuth) {
        authTokenError = 'MALFORMED_HEADER';
      }

      let guestSession: AuthGuestSession | null = null;
      if (!authUser && rawGuestToken && lookup.findGuestSessionByTokenHash) {
        const tokenHash = await sha256Hex(rawGuestToken);
        guestSession = await lookup.findGuestSessionByTokenHash(tokenHash);
      }

      const requestActor: RequestActor | null = authUser
        ? {
            type: 'user',
            userId: authUser.id,
            guestSessionId: null,
            user: authUser,
            guestSession: null,
            isPro,
            timezone: authUser.timezone,
          }
        : guestSession
          ? {
              type: 'guest',
              userId: null,
              guestSessionId: guestSession.id,
              user: null,
              guestSession,
              isPro: false,
              timezone: guestSession.timezone,
            }
          : null;

      return {
        authUser,
        guestSession,
        requestActor,
        isPro,
        authTokenError,
      };
    })
    .macro({
      auth: {
        resolve({ authUser, isPro }) {
          if (!authUser) {
            throw new UnauthorizedException('Authentication required');
          }
          return {
            user: authUser,
            isPro,
          };
        },
      },
      actor: {
        resolve({ requestActor }) {
          if (!requestActor) {
            throw new UnauthorizedException(
              'Authentication (Bearer token) or valid Guest Session (X-Guest-Token) required',
            );
          }
          return {
            actor: requestActor,
          };
        },
      },
      requirePro: {
        resolve({ authUser, isPro }) {
          if (!authUser) {
            throw new UnauthorizedException('Authentication required');
          }
          if (!isPro) {
            throw new ForbiddenException(
              'An active Bandwise Pro subscription is required for this feature',
              undefined,
              'PRO_SUBSCRIPTION_REQUIRED',
            );
          }
          return {
            user: authUser,
            isPro: true as const,
          };
        },
      },
      roles(allowedRoles: UserRole[]) {
        return {
          resolve({ authUser, isPro }) {
            if (!authUser) {
              throw new UnauthorizedException('Authentication required');
            }
            if (!allowedRoles.includes(authUser.role)) {
              throw new ForbiddenException(
                'You do not have permission to perform this action',
                { requiredRoles: allowedRoles },
                'INSUFFICIENT_ROLE',
              );
            }
            return {
              user: authUser,
              isPro,
            };
          },
        };
      },
    });
}
