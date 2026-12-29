import { Elysia } from 'elysia';
import { env } from '../../config/env.config';
import { TooManyRequestsException } from '../exceptions/http.exception';
import { resolveClientIp, type ClientIpContext } from '../utils/client-ip.util';

export interface RateLimitOptions {
  keyPrefix: string;
  max: number;
  windowMs: number;
}

interface BucketEntry {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();

  consume(key: string, max: number, windowMs: number, nowMs = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const windowStart = nowMs - windowMs;
    const existing = this.buckets.get(key);
    const activeTimestamps = existing
      ? existing.timestamps.filter((ts) => ts > windowStart)
      : [];

    if (activeTimestamps.length >= max) {
      const oldest = activeTimestamps[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.buckets.set(key, { timestamps: activeTimestamps });
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    activeTimestamps.push(nowMs);
    this.buckets.set(key, { timestamps: activeTimestamps });

    return {
      allowed: true,
      remaining: Math.max(0, max - activeTimestamps.length),
      retryAfterSeconds: 0,
    };
  }

  clear(): void {
    this.buckets.clear();
  }
}

export const defaultRateLimiter = new SlidingWindowRateLimiter();

export const RateLimitPresets = {
  AUTH: {
    keyPrefix: 'auth',
    max: 10,
    windowMs: 60_000,
  },
  /** Start and callback both count, so this allows ten sign-ins a minute. */
  GOOGLE: {
    keyPrefix: 'google',
    max: 20,
    windowMs: 60_000,
  },
  HEARTBEAT: {
    keyPrefix: 'heartbeat',
    max: 12,
    windowMs: 60_000,
  },
  PLAN_PREVIEW: {
    keyPrefix: 'plan-preview',
    max: 90,
    windowMs: 60_000,
  },
  PLACEMENT_SUBMIT: {
    keyPrefix: 'placement-submit',
    max: 10,
    windowMs: 60_000,
  },
  AI_GRADING: {
    keyPrefix: 'ai-grading',
    max: 6,
    windowMs: 60_000,
  },
  RECORDING_UPLOAD: {
    keyPrefix: 'recording-upload',
    max: 40,
    windowMs: 60_000,
  },
} as const satisfies Record<string, RateLimitOptions>;

function resolveClientIdentifier(ctx: ClientIpContext, userId?: string): string {
  if (userId) return `user:${userId}`;
  return `ip:${resolveClientIp(ctx, env.TRUSTED_PROXY_HOPS)}`;
}

export function createRateLimitGuard(limiter: SlidingWindowRateLimiter = defaultRateLimiter) {
  return new Elysia({ name: 'rate-limit-guard' }).macro({
    rateLimit(options: RateLimitOptions) {
      return {
        beforeHandle(ctx) {
          const authUser = (ctx as { authUser?: { id: string } | null }).authUser;
          const clientKey = resolveClientIdentifier(ctx, authUser?.id);
          const bucketKey = `${options.keyPrefix}:${clientKey}`;
          const result = limiter.consume(bucketKey, options.max, options.windowMs);

          ctx.set.headers['x-ratelimit-limit'] = String(options.max);
          ctx.set.headers['x-ratelimit-remaining'] = String(result.remaining);

          if (!result.allowed) {
            throw new TooManyRequestsException(
              `Rate limit exceeded for ${options.keyPrefix}. Try again in ${result.retryAfterSeconds}s.`,
              result.retryAfterSeconds,
            );
          }
        },
      };
    },
  });
}

export const rateLimitGuard = createRateLimitGuard();
