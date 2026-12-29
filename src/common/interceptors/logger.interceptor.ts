import { Elysia } from 'elysia';
import { env } from '../../config/env.config';

export const loggerInterceptor = new Elysia({ name: 'logger-interceptor' })
  .derive({ as: 'global' }, ({ request, set }) => {
    const incomingId = request.headers.get('x-request-id')?.trim();
    const requestId = incomingId && incomingId.length > 0 ? incomingId : crypto.randomUUID();
    const requestStartNs = Bun.nanoseconds();

    set.headers['x-request-id'] = requestId;

    return {
      requestId,
      requestStartNs,
    };
  })
  .onAfterResponse({ as: 'global' }, ({ request, set, requestId, requestStartNs }) => {
    const elapsedMs =
      typeof requestStartNs === 'number'
        ? Math.round(((Bun.nanoseconds() - requestStartNs) / 1_000_000) * 100) / 100
        : 0;

    if (env.NODE_ENV !== 'test') {
      const url = new URL(request.url);
      const status = typeof set.status === 'number' ? set.status : 200;
      console.info(
        JSON.stringify({
          level: 'info',
          requestId,
          method: request.method,
          path: url.pathname,
          status,
          latencyMs: elapsedMs,
          timestamp: new Date().toISOString(),
        }),
      );
    }
  });
