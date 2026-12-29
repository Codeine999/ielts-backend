import { env } from '../../config/env.config';
import type { Lang } from '../../i18n/localize';
import { recordBestBand } from '../attempts/ielts/shared/rewards';
import type { AttemptStatus, AttemptSubmission, IeltsSkill, Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  PaymentRequiredException,
} from '../../common/exceptions/http.exception';
import type { RequestActor } from '../../common/guards/auth.guard';
import { storageService, type IStorageProvider } from '../../common/storage/storage.service';
import { assertOwner } from '../../common/utils/owner.util';
import {
  attemptSections,
  lockAttempt,
  taskResults,
  withoutSampleAnswer,
} from '../../common/utils/task-grading.util';
import { HEURISTIC_MODELS } from '../../common/utils/rubric-grader.util';
import { calculateRubricBand } from '../../common/utils/band-calculator.util';
import type { AiGateway } from '../../lib/ai/ai-providers';
import type {
  GradeSpeakingDto,
  GradeWritingDto,
  PresignSpeakingAudioDto,
  TranscribeSpeakingDto,
} from './dto/ai-grading.dto';

/** Far longer than any real answer (about 3,000 words). Keeps one request from costing a fortune. */
const MAX_ESSAY_CHARS = 20_000;

interface AttemptToClose {
  id: string;
  skill: IeltsSkill;
  selectedParts: number[];
  sectionId: string | null;
  test: { sections: WritingSection[] };
}

interface WritingSection {
  id: string;
  sectionNumber: number;
  title: string;
  subtitle: string | null;
  content: Prisma.JsonValue;
  answerKey: Prisma.JsonValue;
}

/** What a client gets back, whether the grade is new or was stored before. */
function writingGrade(
  section: WritingSection,
  submission: AttemptSubmission,
  attempt: { status: AttemptStatus; bandScore: number | null },
) {
  const scores = submission.rubricScores as Record<
    'taskAchievementOrResponse' | 'coherenceAndCohesion' | 'lexicalResource' | 'grammaticalRangeAndAccuracy',
    number
  >;
  const isOpen = attempt.status === 'in_progress';
  return {
    submissionId: submission.id,
    attemptId: submission.attemptId,
    sectionId: section.id,
    wordCount: submission.wordCount,
    bandScore: calculateRubricBand([
      scores.taskAchievementOrResponse,
      scores.coherenceAndCohesion,
      scores.lexicalResource,
      scores.grammaticalRangeAndAccuracy,
    ]),
    rubricScores: scores,
    aiModel: submission.aiModel,
    attemptStatus: attempt.status,
    /** Band of the whole paper, once every task has a grade. */
    attemptBandScore: attempt.bandScore,
    ...(isOpen
      ? { feedback: withoutSampleAnswer(submission.aiFeedback) }
      : { feedback: submission.aiFeedback, answerKey: section.answerKey }),
    gradedAt: submission.gradedAt?.toISOString() ?? null,
  };
}

export class AiGradingService {
  private readonly writingInProgress = new Map<string, Promise<ReturnType<typeof writingGrade>>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiGateway,
    private readonly storage: IStorageProvider = storageService,
  ) {}

  /**
   * Grading does not close an attempt the learner is still working on. Once it has been
   * submitted, the grade of its last waiting task turns it into graded.
   */
  private async closeIfSubmitted(
    tx: Prisma.TransactionClient,
    attempt: AttemptToClose,
  ) {
    const current = await tx.testAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      select: { status: true, resultBreakdown: true },
    });
    if (current.status === 'in_progress') return { status: current.status, bandScore: null };

    const sections = attemptSections(attempt, attempt.test.sections);
    const { tasks, bandScore } = await taskResults(tx, attempt.skill, attempt.id, sections);
    const status: AttemptStatus = bandScore === null ? 'submitted' : 'graded';
    await tx.testAttempt.update({
      where: { id: attempt.id },
      data: {
        status,
        bandScore,
        resultBreakdown: { ...(current.resultBreakdown as Prisma.JsonObject), tasks },
      },
    });
    // Writing and Speaking get their band here, after the attempt was handed in.
    await recordBestBand(tx, attempt.id);
    return { status, bandScore };
  }

  async gradeWriting(actor: RequestActor, dto: GradeWritingDto, lang: Lang) {
    const attempt = await this.prisma.testAttempt.findFirst({
      where: { id: dto.attemptId, deletedAt: null },
      include: {
        test: { include: { sections: { orderBy: { sectionNumber: 'asc' } } } },
        submissions: true,
      },
    });

    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    const section = attempt.test.sections.find((s) => s.id === dto.sectionId);
    if (!section) {
      throw new BadRequestException('Section does not belong to this attempt test');
    }

    const existingSub = attempt.submissions.find((s) => s.sectionId === section.id);
    const essayText = dto.essayText ?? existingSub?.essayText ?? '';
    if (attempt.status !== 'in_progress' && essayText !== (existingSub?.essayText ?? '')) {
      throw new BadRequestException('The essay cannot be changed after the attempt has been submitted');
    }
    if (!essayText.trim()) {
      throw new BadRequestException('essayText is required to grade a Writing task');
    }

    if (essayText.length > MAX_ESSAY_CHARS) {
      throw new BadRequestException(`An essay can have at most ${MAX_ESSAY_CHARS} characters`);
    }
    // Guests pay nothing, so their free tests are what limits how often a model is called for them
    if (actor.type === 'guest' && attempt.status === 'in_progress') {
      throw new ForbiddenException('Submit the attempt before asking for a grade', undefined, 'SUBMIT_FIRST');
    }

    // The same text gets the same grade: asking again must not cost another call or another credit
    const graded = existingSub?.gradedAt && existingSub.essayText === essayText ? existingSub : null;
    const isEstimate = HEURISTIC_MODELS.some((model) => model === graded?.aiModel);
    if (graded && !(isEstimate && this.usesModel())) {
      const band = attempt.bandScore === null ? null : Number(attempt.bandScore);
      return writingGrade(section, graded, { status: attempt.status, bandScore: band });
    }

    // Reloading the page while the model is working waits for the answer already on its way
    const key = `${attempt.id}:${section.id}:${essayText}`;
    const running = this.writingInProgress.get(key);
    if (running) return running;
    const job = this.gradeAndStoreWriting(actor, attempt, section, existingSub?.essayText, essayText, lang).finally(() =>
      this.writingInProgress.delete(key),
    );
    this.writingInProgress.set(key, job);
    return job;
  }

  /** An estimate from our own rules costs nothing, so only a real grader uses credits. */
  private usesModel() {
    return this.ai.status().gradeWriting === 'connected';
  }

  private async gradeAndStoreWriting(
    actor: RequestActor,
    attempt: AttemptToClose,
    section: WritingSection,
    storedText: string | null | undefined,
    essayText: string,
    lang: Lang,
  ) {
    const charged = this.usesModel() && (await this.takeCredit(actor, attempt.id));
    try {
      const evaluated = await this.ai.gradeWriting({
        essayText,
        sectionNumber: section.sectionNumber,
        task: { title: section.title, subtitle: section.subtitle, ...(section.content as Prisma.JsonObject) },
        sectionAnswerKey: section.answerKey,
        lang,
      });

      return await this.prisma.$transaction(async (tx) => {
        await lockAttempt(tx, attempt.id);
        const current = await tx.attemptSubmission.findUnique({
          where: { attemptId_sectionId: { attemptId: attempt.id, sectionId: section.id } },
        });
        // Autosaved while the grader was working: keep the newer text and charge nothing.
        if (current && current.essayText !== storedText && current.essayText !== essayText) {
          throw new ConflictException(
            'The essay changed while it was being graded, grade it again',
            undefined,
            'ESSAY_CHANGED',
          );
        }

        const grade = {
          essayText,
          wordCount: evaluated.wordCount,
          rubricScores: evaluated.rubricScores,
          aiFeedback: evaluated.feedback,
          aiModel: evaluated.model,
          gradedAt: new Date(),
        };
        const submission = await tx.attemptSubmission.upsert({
          where: { attemptId_sectionId: { attemptId: attempt.id, sectionId: section.id } },
          update: grade,
          create: { ...grade, attemptId: attempt.id, sectionId: section.id },
        });
        return writingGrade(section, submission, await this.closeIfSubmitted(tx, attempt));
      });
    } catch (error) {
      if (charged) await this.returnCredit(actor.userId!, attempt.id);
      throw error;
    }
  }

  /** Takes the credit before the work starts, so requests sent together cannot spend the same one twice. */
  private async takeCredit(actor: RequestActor, attemptId: string): Promise<boolean> {
    if (actor.type !== 'user' || actor.user.role === 'admin') return false;
    const { userId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.userProfile.updateMany({
        where: { userId, aiCreditsBalance: { gt: 0 } },
        data: { aiCreditsBalance: { decrement: 1 } },
      });
      if (count === 0) {
        if (actor.isPro) return false;
        throw new PaymentRequiredException(
          'Insufficient AI grading credits. Upgrade to Pro or purchase an AI credit pack.',
          { aiCreditsBalance: 0 },
        );
      }
      await tx.creditLedger.create({
        data: { userId, delta: -1, reason: 'ai_writing_grading', referenceId: attemptId },
      });
      return true;
    });
  }

  private async returnCredit(userId: string, attemptId: string) {
    await this.prisma.$transaction([
      this.prisma.userProfile.update({ where: { userId }, data: { aiCreditsBalance: { increment: 1 } } }),
      this.prisma.creditLedger.create({
        data: { userId, delta: 1, reason: 'ai_writing_refund', referenceId: attemptId },
      }),
    ]);
  }

  private transcribe(audioUrl: string | undefined) {
    if (!audioUrl) throw new BadRequestException('Send a transcript or the audioUrl of the recording');
    // The provider will fetch this address, so only our own storage is allowed
    if (!audioUrl.startsWith(`${env.STORAGE_PUBLIC_BASE_URL.replace(/\/+$/, '')}/`))
      throw new BadRequestException('audioUrl must point to an uploaded recording');
    return this.ai.transcribe({ audioUrl });
  }

  /** Text of a recording, so the learner can check it before asking for a grade. */
  async transcribeSpeaking(actor: RequestActor, dto: TranscribeSpeakingDto) {
    const attempt = await this.prisma.testAttempt.findFirst({ where: { id: dto.attemptId, deletedAt: null } });
    if (!attempt) throw new NotFoundException('Test attempt not found');
    assertOwner(attempt, actor);
    return this.transcribe(dto.audioUrl);
  }

  /** Which outside services are connected, so a client can hide what does not work yet. */
  getStatus() {
    return this.ai.status();
  }

  async presignSpeakingUpload(actor: RequestActor, dto: PresignSpeakingAudioDto) {
    const attempt = await this.prisma.testAttempt.findFirst({
      where: { id: dto.attemptId, deletedAt: null },
    });
    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    const ownerId = actor.userId ?? actor.guestSessionId ?? 'guest';
    return this.storage.createPresignedAudioUpload({
      userId: ownerId,
      attemptId: dto.attemptId,
      sectionId: dto.sectionId,
      contentType: dto.contentType,
    });
  }

  async gradeSpeaking(actor: RequestActor, dto: GradeSpeakingDto) {
    const attempt = await this.prisma.testAttempt.findFirst({
      where: { id: dto.attemptId, deletedAt: null },
      include: { test: { include: { sections: { orderBy: { sectionNumber: 'asc' } } } } },
    });
    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    const section = attempt.test.sections.find((s) => s.id === dto.sectionId);
    if (!section) {
      throw new BadRequestException('Section does not belong to this attempt test');
    }

    // Without a transcript there is nothing to grade, so the recording is transcribed first
    const spoken = dto.transcript?.trim() ? null : await this.transcribe(dto.audioUrl);
    const transcript = spoken?.text ?? dto.transcript!;
    const evaluated = await this.ai.gradeSpeaking({
      transcript,
      audioUrl: dto.audioUrl,
      audioDurationSeconds: dto.audioDurationSeconds,
      sectionAnswerKey: section.answerKey,
    });
    const now = new Date();

    const { submission, attemptStatus } = await this.prisma.$transaction(async (tx) => {
      await lockAttempt(tx, attempt.id);
      const upserted = await tx.attemptSubmission.upsert({
        where: {
          attemptId_sectionId: {
            attemptId: attempt.id,
            sectionId: section.id,
          },
        },
        update: {
          ...(dto.audioUrl !== undefined ? { audioUrl: dto.audioUrl } : {}),
          ...(dto.audioDurationSeconds !== undefined
            ? { audioDurationSeconds: dto.audioDurationSeconds }
            : {}),
          transcript,
          wordCount: evaluated.wordCount,
          rubricScores: evaluated.rubricScores as unknown as Prisma.InputJsonValue,
          aiFeedback: evaluated.feedback as unknown as Prisma.InputJsonValue,
          aiModel: evaluated.model,
          gradedAt: now,
        },
        create: {
          attemptId: attempt.id,
          sectionId: section.id,
          audioUrl: dto.audioUrl ?? null,
          audioDurationSeconds: dto.audioDurationSeconds ?? null,
          transcript,
          wordCount: evaluated.wordCount,
          rubricScores: evaluated.rubricScores as unknown as Prisma.InputJsonValue,
          aiFeedback: evaluated.feedback as unknown as Prisma.InputJsonValue,
          aiModel: evaluated.model,
          gradedAt: now,
        },
      });

      const { status } = await this.closeIfSubmitted(tx, attempt);

      return { submission: upserted, attemptStatus: status };
    });


    return {
      submissionId: submission.id,
      attemptId: attempt.id,
      sectionId: section.id,
      bandScore: evaluated.bandScore,
      rubricScores: evaluated.rubricScores,
      attemptStatus,
      feedback:
        attemptStatus === 'in_progress' ? withoutSampleAnswer(evaluated.feedback) : evaluated.feedback,
      gradedAt: now.toISOString(),
    };
  }
}
