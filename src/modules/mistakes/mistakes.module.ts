import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { MistakesService } from './mistakes.service';
import { createMistakesController } from './mistakes.controller';

export function createMistakesModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  return createMistakesController(new MistakesService(prisma), guards);
}
