import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { createAdsController } from './ads.controller';
import { AdsService } from './ads.service';

export function createAdsModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  return createAdsController(new AdsService(prisma), guards);
}
