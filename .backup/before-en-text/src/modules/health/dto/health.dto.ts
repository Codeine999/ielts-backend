import { z } from 'zod';

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  version: z.string(),
  uptimeSeconds: z.number(),
  timestamp: z.string(),
  database: z.object({
    connected: z.boolean(),
    latencyMs: z.number(),
  }),
});

export type HealthResponseDto = z.infer<typeof HealthResponseSchema>;
