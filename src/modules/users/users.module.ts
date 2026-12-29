import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { UsersService } from './users.service';
import { createUsersController } from './users.controller';

export function createUsersModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  const service = new UsersService(prisma);
  return createUsersController(service, guards);
}
