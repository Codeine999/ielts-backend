import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import type { IStorageProvider } from '../../common/storage/storage.service';
import type { AiGateway } from '../../lib/ai/ai-providers';
import { createIeltsModule } from './ielts/ielts.module';

/** Exam sessions, one folder per exam. TOEIC would sit beside `ielts`. */
export function createAttemptsModule(
  prisma: PrismaService,
  guards: AuthGuardMacroApp,
  ai: AiGateway,
  storage?: IStorageProvider,
  recordings?: IStorageProvider,
) {
  return createIeltsModule(prisma, guards, ai, storage, recordings);
}
