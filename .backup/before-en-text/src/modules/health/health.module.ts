import type { PrismaService } from '../../database/prisma.service';
import { HealthService } from './health.service';
import { createHealthController } from './health.controller';

export function createHealthModule(prisma: PrismaService) {
  const service = new HealthService(prisma);
  return createHealthController(service);
}
