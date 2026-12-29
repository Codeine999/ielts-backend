import type { HealthResponseDto } from './dto/health.dto';
import type { PrismaService } from '../../database/prisma.service';

export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  async getHealthStatus(): Promise<HealthResponseDto> {
    const dbCheck = await this.prisma.ping();

    return {
      status: dbCheck.ok ? 'ok' : 'degraded',
      service: 'bandwise-api',
      version: '1.0.0',
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      timestamp: new Date().toISOString(),
      database: {
        connected: dbCheck.ok,
        latencyMs: dbCheck.latencyMs,
      },
    };
  }
}
