import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import type { AiGateway } from '../../lib/ai/ai-providers';
import { storageService, type IStorageProvider } from '../../common/storage/storage.service';
import { TestsService } from '../tests/tests.service';
import { createExamContentController } from './exam-content.controller';
import { ExamContentService } from './exam-content.service';

export const createExamContentService = (
  prisma: PrismaService,
  ai: AiGateway,
  storage: IStorageProvider = storageService,
) => new ExamContentService(new TestsService(prisma), ai, storage);

export function createExamContentModule(prisma: PrismaService, guards: AuthGuardMacroApp, ai: AiGateway, storage?: IStorageProvider) {
  return createExamContentController(createExamContentService(prisma, ai, storage), guards);
}
