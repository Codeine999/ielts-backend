import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { AuthService } from './auth.service';
import { createAuthController } from './auth.controller';
import { createGoogleOAuth, type GoogleOAuth } from './google-oauth';

export function createAuthModule(
  prisma: PrismaService,
  guards: AuthGuardMacroApp,
  google: GoogleOAuth | null = createGoogleOAuth(),
) {
  const service = new AuthService(prisma);
  return createAuthController(service, guards, google);
}
