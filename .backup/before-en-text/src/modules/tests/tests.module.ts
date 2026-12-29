import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { TestsService } from './tests.service';
import { createTestsController } from './tests.controller';

export function createTestsModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  const service = new TestsService(prisma);
  return createTestsController(service, guards);
}
