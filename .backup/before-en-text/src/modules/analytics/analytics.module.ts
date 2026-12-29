import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { AnalyticsService } from './analytics.service';
import { createAnalyticsController } from './analytics.controller';

export function createAnalyticsModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  return createAnalyticsController(new AnalyticsService(prisma), guards);
}
