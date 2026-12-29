import { Prisma } from '../../../../generated/prisma/client';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '../../../../common/exceptions/http.exception';
import type { RequestActor } from '../../../../common/guards/auth.guard';
import { env } from '../../../../config/env.config';
import { hmacSha256Hex } from '../../../../common/utils/crypto.util';
import { isUuid } from '../../../../common/utils/uuid.util';
import { activeSeconds, secondsBetween, timeLimitSeconds } from '../../../../common/utils/study-stats.util';
import { lockAttempt } from '../../../../common/utils/task-grading.util';
import type { PrismaService } from '../../../../database/prisma.service';
import { assertOwner, ownerWhere } from '../../../../common/utils/owner.util';
import { fullTestInclude } from '../../../tests/tests.query';
import { normalizeIncomingAnswers } from './answers';
import { serializeAttemptDetail } from './attempt.serializer';
import { attemptWithDetailsInclude, type AttemptWithDetails } from './attempt.types';
import type {
  ListAttemptsQuery,
  SaveAttemptProgressDto,
  StartAttemptDto,
  SubmitAttemptDto,
} from './attempts.dto';
import { GRADERS } from './graders';
import { awardXp, recordBestBand } from './rewards';
import { resolveSelectedSections, selectedPartsOf } from './sections';
import { recordStudyProgress } from './study-progress';

/** The life of an attempt: start, save, pause, submit, history. Marking is in each skill's grader. */
export class AttemptsService {
  constructor(private readonly prisma: PrismaService) {}

  private async findAttemptById(
    attemptId: string,
    { includeDeleted = false } = {},
  ): Promise<AttemptWithDetails | null> {
    return this.prisma.testAttempt.findFirst({
      where: {
        id: attemptId,
        ...(includeDeleted ? {} : { deletedAt: null }),
      },
      include: attemptWithDetailsInclude,
    });
  }

  private async findActiveGoalForOwner(owner: { userId?: string | null; guestSessionId?: string | null }) {
    if (owner.userId) {
      return this.prisma.studyGoal.findFirst({
        where: { userId: owner.userId, isActive: true },
      });
    }
    if (owner.guestSessionId) {
      return this.prisma.studyGoal.findFirst({
        where: { guestSessionId: owner.guestSessionId, isActive: true },
      });
    }
    return null;
  }

  /** Creates a guest's attempt unless their address has used up the limit, then returns null. */
  private async createGuestAttempt(
    data: Prisma.TestAttemptUncheckedCreateInput & { guestIpHash: string },
    quota: { limit: number; since: Date },
  ): Promise<AttemptWithDetails | null> {
    const id = await this.prisma.$transaction(async (tx) => {
      // One at a time per address, so requests sent together cannot all pass the count.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${data.guestIpHash}, 0))`;
      // Deleted attempts are counted too: removing history does not give a test back.
      const used = await tx.testAttempt.count({
        where: { guestIpHash: data.guestIpHash, startedAt: { gte: quota.since } },
      });
      if (used >= quota.limit) return null;
      const created = await tx.testAttempt.create({ data, select: { id: true } });
      return created.id;
    });
    return id ? this.findAttemptById(id) : null;
  }

  /** The attempt already created with this client-chosen id, if any. */
  private async findStarted(actor: RequestActor, id: string) {
    const attempt = await this.findAttemptById(id, { includeDeleted: true });
    if (!attempt) return null;
    assertOwner(attempt, actor);
    if (attempt.deletedAt) throw new NotFoundException('Test attempt not found');
    return serializeAttemptDetail(
      attempt,
      await this.findActiveGoalForOwner({
        userId: actor.userId,
        guestSessionId: actor.guestSessionId,
      }),
    );
  }

  private async createWithinGuestLimit(
    data: Prisma.TestAttemptUncheckedCreateInput,
    clientIp: string,
  ) {
    const windowDays = env.GUEST_TEST_WINDOW_DAYS;
    return this.createGuestAttempt(
      { ...data, guestIpHash: await hmacSha256Hex(env.JWT_ACCESS_SECRET, `guest-ip:${clientIp}`) },
      {
        limit: env.GUEST_TEST_LIMIT,
        since: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
      },
    );
  }

  async startAttempt(actor: RequestActor, dto: StartAttemptDto, clientIp: string) {
    const started = dto.id ? await this.findStarted(actor, dto.id) : null;
    if (started) return started;

    const testKey = dto.testId.replace(/\.json$/i, '');
    const test = await this.prisma.test.findFirst({
      where: { ...(isUuid(testKey) ? { id: testKey } : { slug: testKey }), isPublished: true },
      include: fullTestInclude,
    });
    if (!test) {
      throw new NotFoundException(`Published test "${dto.testId}" not found`);
    }

    if (test.isPremium && !actor.isPro) {
      throw new ForbiddenException(
        'An active Bandwise Pro subscription is required for premium tests',
        { testId: test.id, slug: test.slug },
        'PRO_SUBSCRIPTION_REQUIRED',
      );
    }

    const selection = resolveSelectedSections(test, {
      sectionId: dto.sectionId,
      partIndex: dto.partIndex,
      selectedParts: dto.selectedParts,
    });

    const totalQuestions = selection.activeSections.reduce(
      (sum, sec) => sum + sec.questions.length,
      0,
    );
    const isTimed = dto.isTimed ?? true;
    const durationLimit = timeLimitSeconds(test, selection.activeSections);

    const latest = await this.prisma.testAttempt.aggregate({
      where: { ...ownerWhere(actor), testId: test.id },
      _max: { attemptNumber: true },
    });
    const attemptNumber = (latest._max.attemptNumber ?? 0) + 1;

    let created: AttemptWithDetails | null;
    try {
      const data: Prisma.TestAttemptUncheckedCreateInput = {
        id: dto.id,
        userId: actor.userId,
        guestSessionId: actor.guestSessionId,
        testId: test.id,
        sectionId: selection.sectionId,
        selectedParts: selection.selectedParts,
        skill: test.skill,
        attemptNumber,
        status: 'in_progress',
        isTimed,
        timeSpentSeconds: 0,
        remainingSeconds: isTimed ? durationLimit : null,
        totalQuestions,
        answeredCount: 0,
      };
      created =
        actor.type === 'guest'
          ? await this.createWithinGuestLimit(data, clientIp)
          : await this.prisma.testAttempt.create({ data, include: attemptWithDetailsInclude });
    } catch (error) {
      // The same request arrived twice at once and the other one won.
      const existing = dto.id ? await this.findStarted(actor, dto.id) : null;
      if (existing) return existing;
      throw error;
    }

    if (!created) {
      // A repeat of the request that took the last free test still gets its attempt.
      const existing = dto.id ? await this.findStarted(actor, dto.id) : null;
      if (existing) return existing;
      // 403, not 401: the web app answers 401 by asking for a new guest session.
      throw new ForbiddenException(
        'Free test limit reached. Sign in to continue.',
        { limit: env.GUEST_TEST_LIMIT, windowDays: env.GUEST_TEST_WINDOW_DAYS },
        'GUEST_TEST_LIMIT_REACHED',
      );
    }

    const activeGoal = await this.findActiveGoalForOwner({
      userId: actor.userId,
      guestSessionId: actor.guestSessionId,
    });

    return serializeAttemptDetail(created, activeGoal);
  }

  async saveProgress(actor: RequestActor, attemptId: string, dto: SaveAttemptProgressDto) {
    const attempt = await this.findAttemptById(attemptId);
    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    if (attempt.status !== 'in_progress') {
      throw new BadRequestException('Cannot modify answers after the attempt has been submitted');
    }

    const patches = normalizeIncomingAnswers(attempt.test, dto, attempt.answers);

    await this.prisma.$transaction(async (tx) => {
      await lockAttempt(tx, attempt.id);
      const { status } = await tx.testAttempt.findUniqueOrThrow({
        where: { id: attempt.id },
        select: { status: true },
      });
      if (status !== 'in_progress') {
        throw new BadRequestException('Cannot modify answers after the attempt has been submitted');
      }

      for (const patch of patches.values()) {
        await tx.attemptAnswer.upsert({
          where: {
            attemptId_questionId: {
              attemptId: attempt.id,
              questionId: patch.questionId,
            },
          },
          update: {
            ...(patch.userAnswer !== undefined ? { userAnswer: patch.userAnswer } : {}),
            ...(patch.isFlagged !== undefined ? { isFlagged: patch.isFlagged } : {}),
            ...(patch.crossedOptions !== undefined ? { crossedOptions: patch.crossedOptions } : {}),
          },
          create: {
            attemptId: attempt.id,
            questionId: patch.questionId,
            userAnswer: patch.userAnswer ?? null,
            isFlagged: patch.isFlagged ?? false,
            crossedOptions: patch.crossedOptions ?? [],
          },
        });
      }

      const grader = GRADERS[attempt.skill];
      await grader.saveDraft?.(tx, attempt, dto);
      const answeredCount = await grader.countAnswered(tx, attempt.id);

      await tx.testAttempt.update({
        where: { id: attempt.id },
        data: {
          answeredCount,
          ...(dto.highlights !== undefined
            ? { highlights: dto.highlights as Prisma.InputJsonValue }
            : {}),
          ...(dto.strokes !== undefined ? { strokes: dto.strokes as Prisma.InputJsonValue } : {}),
          ...(dto.timeSpentSeconds !== undefined ? { timeSpentSeconds: dto.timeSpentSeconds } : {}),
          ...(dto.remainingSeconds !== undefined
            ? { remainingSeconds: dto.remainingSeconds }
            : {}),
        },
      });
    });

    const refreshed = await this.findAttemptById(attempt.id);
    const activeGoal = await this.findActiveGoalForOwner({
      userId: actor.userId,
      guestSessionId: actor.guestSessionId,
    });
    return serializeAttemptDetail(refreshed!, activeGoal);
  }

  /** Stops or restarts the clock that practice time is measured with. Safe to repeat. */
  async setPaused(actor: RequestActor, attemptId: string, paused: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await lockAttempt(tx, attemptId);
      const attempt = await tx.testAttempt.findFirst({ where: { id: attemptId, deletedAt: null } });
      if (!attempt) throw new NotFoundException('Test attempt not found');
      assertOwner(attempt, actor);
      if (attempt.status !== 'in_progress') {
        throw new BadRequestException('Cannot pause an attempt after it has been submitted');
      }

      const now = new Date();
      let { pausedAt, pausedSeconds } = attempt;
      if (paused) {
        pausedAt ??= now;
      } else if (pausedAt) {
        pausedSeconds += secondsBetween(pausedAt, now);
        pausedAt = null;
      }
      await tx.testAttempt.update({ where: { id: attempt.id }, data: { pausedAt, pausedSeconds } });
      return { id: attempt.id, pausedAt: pausedAt?.toISOString() ?? null, pausedSeconds };
    });
  }

  async submitAttempt(
    actor: RequestActor,
    attemptId: string,
    dto?: SubmitAttemptDto,
    /** Created and submitted in one request, so there was no time in the room to measure. */
    oneShot = false,
  ) {
    const attempt = await this.findAttemptById(attemptId);
    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    if (attempt.status === 'submitted' || attempt.status === 'graded') {
      const activeGoal = await this.findActiveGoalForOwner({
        userId: actor.userId,
        guestSessionId: actor.guestSessionId,
      });
      return serializeAttemptDetail(attempt, activeGoal);
    }

    const patches = normalizeIncomingAnswers(attempt.test, dto, attempt.answers);
    const parts = selectedPartsOf(attempt)
      .map((partIndex) => ({ partIndex, section: attempt.test.sections[partIndex]! }))
      .filter((item) => Boolean(item.section));

    const timeSpentSeconds =
      dto?.timeSpentSeconds ??
      (attempt.timeSpentSeconds > 0
        ? attempt.timeSpentSeconds
        : Math.max(
            1,
            Math.round((Date.now() - attempt.startedAt.getTime()) / 1000),
          ));

    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      // A second submit sent at the same moment must not count the study time twice.
      await lockAttempt(tx, attempt.id);
      const current = await tx.testAttempt.findUniqueOrThrow({
        where: { id: attempt.id },
        select: { status: true, pausedAt: true, pausedSeconds: true },
      });
      if (current.status !== 'in_progress') return;

      // Capped, so a tab left open overnight does not count as a night of practice.
      const limit = timeLimitSeconds(
        attempt.test,
        parts.map((item) => item.section),
      );
      const measured = oneShot
        ? (dto?.timeSpentSeconds ?? 0)
        : activeSeconds({ startedAt: attempt.startedAt, ...current }, now);
      const countedSeconds = Math.min(measured, attempt.isTimed ? limit : limit * 2);
      await tx.testAttempt.update({
        where: { id: attempt.id },
        data: { activeSeconds: countedSeconds, pausedAt: null },
      });

      await GRADERS[attempt.skill].submit(tx, { actor, attempt, parts, patches, dto, timeSpentSeconds, now });

      if (actor.type === 'user') {
        await recordStudyProgress(tx, actor, attempt, countedSeconds, now);
        // Handing in a blank paper earns nothing.
        if ((await GRADERS[attempt.skill].countAnswered(tx, attempt.id)) > 0)
          await awardXp(tx, actor.userId, attempt, parts.length);
        await recordBestBand(tx, attempt.id);
      }
    });

    const gradedAttempt = await this.findAttemptById(attempt.id);
    const activeGoal = await this.findActiveGoalForOwner({
      userId: actor.userId,
      guestSessionId: actor.guestSessionId,
    });

    return serializeAttemptDetail(gradedAttempt!, activeGoal);
  }

  /**
   * Direct one-shot exam submission (`POST /api/tests/:idOrSlug/submit`)
   * Starts an attempt and immediately grades & saves the user's/guest's answers!
   */
  async directSubmitTest(
    actor: RequestActor,
    idOrSlug: string,
    clientIp: string,
    dto?: SubmitAttemptDto,
  ) {
    const started = await this.startAttempt(
      actor,
      {
        id: dto?.id,
        testId: idOrSlug,
        sectionId: dto?.sectionId,
        partIndex: dto?.partIndex,
        selectedParts: dto?.selectedParts,
        isTimed: dto?.isTimed,
      },
      clientIp,
    );

    return this.submitAttempt(actor, started.id, dto, true);
  }

  async getAttempt(actor: RequestActor, attemptId: string) {
    const attempt = await this.findAttemptById(attemptId);
    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    const activeGoal = await this.findActiveGoalForOwner({
      userId: actor.userId,
      guestSessionId: actor.guestSessionId,
    });

    return serializeAttemptDetail(attempt, activeGoal);
  }

  async listAttempts(actor: RequestActor, query: ListAttemptsQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.TestAttemptWhereInput = {
      deletedAt: null,
      ...ownerWhere(actor),
    };

    if (query.skill) where.skill = query.skill;
    if (query.status) where.status = query.status;
    if (query.testId) {
      if (isUuid(query.testId)) {
        where.testId = query.testId;
      } else {
        where.test = { slug: query.testId };
      }
    }

    const [items, total] = await Promise.all([
      this.prisma.testAttempt.findMany({
        where,
        skip,
        take: limit,
        orderBy: { startedAt: 'desc' },
        include: {
          test: {
            select: {
              id: true,
              slug: true,
              title: true,
              skill: true,
              module: true,
              moduleLabel: true,
              format: true,
              difficulty: true,
              durationSeconds: true,
              totalQuestions: true,
            },
          },
          section: {
            select: { id: true, sectionNumber: true, partKey: true, title: true },
          },
        },
      }),
      this.prisma.testAttempt.count({ where }),
    ]);

    return {
      items: items.map((a) => ({
        id: a.id,
        testId: a.testId,
        test: a.test,
        section: a.section,
        selectedParts: a.selectedParts,
        skill: a.skill,
        attemptNumber: a.attemptNumber,
        status: a.status,
        isTimed: a.isTimed,
        timeSpentSeconds: a.timeSpentSeconds,
        totalQuestions: a.totalQuestions,
        answeredCount: a.answeredCount,
        correctCount: a.correctCount,
        bandScore: a.bandScore !== null ? Number(a.bandScore) : null,
        resultBreakdown: a.resultBreakdown,
        startedAt: a.startedAt.toISOString(),
        submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async deleteAttempt(actor: RequestActor, attemptId: string) {
    const attempt = await this.findAttemptById(attemptId);
    if (!attempt) {
      throw new NotFoundException('Test attempt not found');
    }
    assertOwner(attempt, actor);

    await this.prisma.testAttempt.update({
      where: { id: attempt.id },
      data: { deletedAt: new Date() },
    });
    return { deleted: true, id: attempt.id };
  }
}
