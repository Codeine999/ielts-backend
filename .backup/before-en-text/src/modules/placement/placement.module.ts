import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { createPlacementController } from './placement.controller';
import { PlacementService } from './placement.service';

export const createPlacementService = (prisma: PrismaService) => new PlacementService(prisma);

export function createPlacementModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  return createPlacementController(createPlacementService(prisma), guards);
}
