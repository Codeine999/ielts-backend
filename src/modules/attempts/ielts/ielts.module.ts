import { Elysia } from 'elysia';
import type { PrismaService } from '../../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../../common/guards/auth.guard';
import { recordingStorage, type IStorageProvider } from '../../../common/storage/storage.service';
import type { AiGateway } from '../../../lib/ai/ai-providers';
import { createExamContentService } from '../../exam-content/exam-content.module';
import { TestsService } from '../../tests/tests.service';
import { createIeltsAdminController } from './admin/ielts-admin.controller';
import { IeltsAdminService } from './admin/ielts-admin.service';
import { createAttemptsController } from './shared/attempts.controller';
import { AttemptsService } from './shared/attempts.service';
import { createListeningController } from './listening/listening.controller';
import { ListeningService } from './listening/listening.service';
import { createReadingController } from './reading/reading.controller';
import { ReadingService } from './reading/reading.service';
import { createSpeakingController } from './speaking/speaking.controller';
import { SpeakingService } from './speaking/speaking.service';
import { createWritingController } from './writing/writing.controller';
import { WritingService } from './writing/writing.service';

/** IELTS: /api/ielts, /api/admin/ielts and the older /api/attempts that the web app still calls. */
export function createIeltsModule(
  prisma: PrismaService,
  guards: AuthGuardMacroApp,
  ai: AiGateway,
  storage?: IStorageProvider,
  recordings: IStorageProvider = recordingStorage,
) {
  const attempts = new AttemptsService(prisma);
  const content = createExamContentService(prisma, ai, storage);
  const listening = new ListeningService(prisma, attempts, content, new TestsService(prisma));
  const reading = new ReadingService(prisma, attempts, content);
  const writing = new WritingService(prisma, attempts, content);
  const speaking = new SpeakingService(prisma, attempts, content, recordings);
  const admin = new IeltsAdminService({ listening, reading, writing, speaking });
  return new Elysia({ name: 'ielts-module' })
    .use(createAttemptsController(attempts, guards))
    .use(createIeltsAdminController(admin, guards))
    .use(createListeningController(listening, guards))
    .use(createReadingController(reading, guards))
    .use(createWritingController(writing, guards))
    .use(createSpeakingController(speaking, guards));
}
