import type { PrismaService } from '../../../../database/prisma.service';
import { activeSeconds } from '../../../../common/utils/study-stats.util';
import type { ExamContentService } from '../../../exam-content/exam-content.service';
import type { TestsService } from '../../../tests/tests.service';
import type { AttemptsService } from '../shared/attempts.service';
import { IeltsAttemptsService, type AttemptDetail } from '../shared/ielts-attempts.service';

export class ListeningService extends IeltsAttemptsService {
  constructor(
    prisma: PrismaService,
    attempts: AttemptsService,
    content: ExamContentService,
    private readonly tests: TestsService,
  ) {
    super(prisma, attempts, content, 'listening');
  }

  /** Also says which parts still need a recording attached. */
  override async createPaper(paper: unknown, replace = false) {
    const result = await super.createPaper(paper, replace);
    const test = await this.tests.findTestByIdOrSlug(result.slug, true);
    return { ...result, partsWithoutAudio: test!.sections.filter((s) => !s.audioUrl).map((s) => s.partKey) };
  }

  /**
   * While the exam is open, adds where each recording sits on the exam's clock and how far the
   * clock has run, so a player can resume at the right second after a reload.
   */
  protected override async present(attempt: AttemptDetail) {
    if (!('sections' in attempt) || !attempt.sections) return attempt;

    const clock = await this.prisma.testAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      select: { startedAt: true, pausedAt: true, pausedSeconds: true },
    });
    let startsAtSeconds = 0;
    const timeline = attempt.sections.map((section) => {
      const part = {
        sectionId: section.id,
        partKey: section.partKey,
        audioUrl: section.audioUrl,
        startsAtSeconds,
        durationSeconds: section.durationSeconds ?? 0,
      };
      startsAtSeconds += part.durationSeconds;
      return part;
    });

    return { ...attempt, elapsedSeconds: activeSeconds(clock, new Date()), timeline };
  }
}
