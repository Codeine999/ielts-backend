import type { PrismaService } from '../../../../database/prisma.service';
import type { ExamContentService } from '../../../exam-content/exam-content.service';
import type { AttemptsService } from '../shared/attempts.service';
import { IeltsAttemptsService } from '../shared/ielts-attempts.service';

export class WritingService extends IeltsAttemptsService {
  constructor(prisma: PrismaService, attempts: AttemptsService, content: ExamContentService) {
    super(prisma, attempts, content, 'writing');
  }
}
