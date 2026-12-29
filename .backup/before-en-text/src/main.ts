import { env } from './config/env.config';
import { prismaService } from './database/prisma.service';
import { app } from './app.module';

async function bootstrap(): Promise<void> {
  try {
    await prismaService.onModuleInit();
    console.info('[Database] Connected to PostgreSQL');
  } catch (error) {
    console.error('[Database] Initial PostgreSQL connection failed:', error);
    process.exit(1);
  }

  app.listen(env.PORT, ({ hostname, port }) => {
    console.info(`[Bandwise API] Listening on http://${hostname}:${port}`);
    console.info(`[Bandwise Docs] OpenAPI available at http://${hostname}:${port}/api/docs`);
  });

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`\n[Bandwise API] Received ${signal}. Starting graceful shutdown...`);
    try {
      await app.stop();
      await prismaService.onModuleDestroy();
      console.info('[Bandwise API] Shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('[Bandwise API] Error during graceful shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
