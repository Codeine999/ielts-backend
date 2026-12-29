import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),

  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://bandwise:bandwise_secret@localhost:5434/bandwise_db?schema=public'),
  REDIS_URL: z.string().optional(),

  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('bandwise-dev-jwt-access-secret-change-in-production-32chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().min(1).max(365).default(30),

  /** OAuth client of type "Web application". Empty turns "Continue with Google" off. */
  GOOGLE_CLIENT_ID: z.string().trim().default(''),
  GOOGLE_CLIENT_SECRET: z.string().trim().default(''),

  /** Tests a visitor without an account may start from one IP address within the window. */
  GUEST_TEST_LIMIT: z.coerce.number().int().min(0).default(10),
  GUEST_TEST_WINDOW_DAYS: z.coerce.number().int().min(1).default(30),
  /** Proxies in front of the API that add to X-Forwarded-For. 0 means clients connect directly. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).default(0),

  STORAGE_ENDPOINT: z.string().default('https://mock-r2.bandwise.local'),
  STORAGE_BUCKET: z.string().default('bandwise-speaking-audio'),
  STORAGE_PUBLIC_BASE_URL: z.string().default('https://cdn.bandwise.local'),
  STORAGE_ACCESS_KEY_ID: z.string().default('mock-access-key'),
  STORAGE_SECRET_ACCESS_KEY: z.string().default('mock-secret-key'),
  /** A second bucket with no public access, for candidates' recordings. Empty turns saving them off. */
  STORAGE_PRIVATE_BUCKET: z.string().trim().default(''),

  /** OpenRouter key. Empty means no model is connected: Writing falls back to a rule-based estimate. */
  LLM_API_KEY: z.string().trim().default(''),
  LLM_BASE_URL: z.url().default('https://openrouter.ai/api/v1'),
  /** Any model on openrouter.ai/models that supports structured outputs. */
  LLM_MODEL: z.string().min(1).default('anthropic/claude-sonnet-5.6'),
  /** The voice that reads the Speaking questions, used by `bun run speaking:audio`. */
  TTS_MODEL: z.string().min(1).default('elevenlabs/eleven-v4'),
  TTS_VOICE: z.string().min(1).default('alice'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(110_000).default(90_000),
  BILLING_WEBHOOK_SECRET: z.string().default('whsec_bandwise_dev_secret'),
});

export type EnvConfig = z.infer<typeof EnvSchema>;

export function loadEnvConfig(rawEnv: Record<string, string | undefined> = process.env): EnvConfig {
  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }

  if (parsed.data.NODE_ENV === 'production' && parsed.data.JWT_ACCESS_SECRET.includes('bandwise-dev-')) {
    throw new Error('Production environment requires a non-default JWT_ACCESS_SECRET');
  }

  return parsed.data;
}

export const env = loadEnvConfig();
