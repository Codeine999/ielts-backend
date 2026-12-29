import { Elysia } from 'elysia';
import { HealthResponseSchema } from './dto/health.dto';
import type { HealthService } from './health.service';

export function createHealthController(healthService: HealthService) {
  return new Elysia({ name: 'health-controller', prefix: '/api/health' }).get(
    '/',
    async ({ set }) => {
      const result = await healthService.getHealthStatus();
      if (result.status === 'degraded') {
        set.status = 503;
      }
      return result;
    },
    {
      response: {
        200: HealthResponseSchema,
        503: HealthResponseSchema,
      },
      detail: {
        tags: ['Health'],
        summary: 'Check API uptime and PostgreSQL connectivity',
      },
    },
  );
}
