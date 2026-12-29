import { liveStreak, streakAfterVisit } from '../../common/utils/study-stats.util';
import type { IeltsModule, IeltsSkill, Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '../../common/exceptions/http.exception';
import type { RequestActor } from '../../common/guards/auth.guard';
import {
  effectiveBand,
  estimateOverallBand,
  roundToIeltsBand,
} from '../../common/utils/band-calculator.util';
import { ownerWhere } from '../../common/utils/owner.util';
import {
  addUtcCalendarDays,
  diffUtcCalendarDays,
  formatStudyDateUtc,
  getIsoWeekday,
  getStudyDateContext,
  parseStudyDateUtc,
} from '../../common/utils/timezone.util';
import { isUuid } from '../../common/utils/uuid.util';
import type {
  CreateStudyTaskDto,
  ListStudyTasksQuery,
  StudyHeartbeatDto,
  UpdateStudyTaskDto,
  UpsertStudyGoalDto,
} from './dto/study-plan.dto';

const SKILLS: readonly IeltsSkill[] = ['reading', 'listening', 'writing', 'speaking'];

export class StudyPlanService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeGoal(goal: {
    id: string;
    userId: string | null;
    guestSessionId: string | null;
    testModule: IeltsModule;
    targetOverallBand: Prisma.Decimal;
    targetReadingBand: Prisma.Decimal | null;
    targetListeningBand: Prisma.Decimal | null;
    targetWritingBand: Prisma.Decimal | null;
    targetSpeakingBand: Prisma.Decimal | null;
    examDate: Date | null;
    dailyTargetMinutes: number;
    weeklyTargetTasks: number;
    preferredStudyDays: number[];
    notes: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: goal.id,
      ownerId: goal.userId ?? goal.guestSessionId,
      ownerType: goal.userId ? ('user' as const) : ('guest' as const),
      testModule: goal.testModule,
      targetOverallBand: Number(goal.targetOverallBand),
      targetReadingBand: goal.targetReadingBand !== null ? Number(goal.targetReadingBand) : null,
      targetListeningBand:
        goal.targetListeningBand !== null ? Number(goal.targetListeningBand) : null,
      targetWritingBand: goal.targetWritingBand !== null ? Number(goal.targetWritingBand) : null,
      targetSpeakingBand:
        goal.targetSpeakingBand !== null ? Number(goal.targetSpeakingBand) : null,
      examDate: goal.examDate ? formatStudyDateUtc(goal.examDate) : null,
      dailyTargetMinutes: goal.dailyTargetMinutes,
      weeklyTargetTasks: goal.weeklyTargetTasks,
      preferredStudyDays: goal.preferredStudyDays,
      notes: goal.notes,
      isActive: goal.isActive,
      createdAt: goal.createdAt.toISOString(),
      updatedAt: goal.updatedAt.toISOString(),
    };
  }

  async upsertGoal(actor: RequestActor, dto: UpsertStudyGoalDto) {
    const overall = roundToIeltsBand(dto.targetOverallBand);
    const reading =
      dto.targetReadingBand !== undefined && dto.targetReadingBand !== null
        ? roundToIeltsBand(dto.targetReadingBand)
        : null;
    const listening =
      dto.targetListeningBand !== undefined && dto.targetListeningBand !== null
        ? roundToIeltsBand(dto.targetListeningBand)
        : null;
    const writing =
      dto.targetWritingBand !== undefined && dto.targetWritingBand !== null
        ? roundToIeltsBand(dto.targetWritingBand)
        : null;
    const speaking =
      dto.targetSpeakingBand !== undefined && dto.targetSpeakingBand !== null
        ? roundToIeltsBand(dto.targetSpeakingBand)
        : null;

    const examDate = dto.examDate ? parseStudyDateUtc(dto.examDate) : null;
    const testModule: IeltsModule =
      dto.testModule ??
      (actor.type === 'guest' ? actor.guestSession.testModule : 'academic');

    const goal = await this.prisma.$transaction(async (tx) => {
      if (actor.type === 'user') {
        await tx.studyGoal.updateMany({
          where: { userId: actor.userId, isActive: true },
          data: { isActive: false },
        });
      } else {
        await tx.studyGoal.updateMany({
          where: { guestSessionId: actor.guestSessionId, isActive: true },
          data: { isActive: false },
        });
        await tx.guestSession.update({
          where: { id: actor.guestSessionId },
          data: { testModule, lastActiveAt: new Date() },
        });
      }

      const created = await tx.studyGoal.create({
        data: {
          userId: actor.userId,
          guestSessionId: actor.guestSessionId,
          testModule,
          targetOverallBand: overall,
          targetReadingBand: reading,
          targetListeningBand: listening,
          targetWritingBand: writing,
          targetSpeakingBand: speaking,
          examDate,
          dailyTargetMinutes: dto.dailyTargetMinutes ?? 30,
          weeklyTargetTasks: dto.weeklyTargetTasks ?? 5,
          preferredStudyDays: dto.preferredStudyDays ?? [1, 2, 3, 4, 5],
          notes: dto.notes ?? null,
          isActive: true,
        },
      });

      if (actor.type === 'user') {
        await tx.userProfile.upsert({
          where: { userId: actor.userId },
          update: {
            testModule,
            targetBand: overall,
            ...(dto.examDate !== undefined ? { examDate } : {}),
          },
          create: {
            userId: actor.userId,
            testModule,
            targetBand: overall,
            examDate,
          },
        });
      }

      return created;
    });

    let generatedTasksCount = 0;
    if (actor.type === 'user' && dto.generateTasks !== false) {
      const generated = await this.generateAdaptiveTasks(actor.userId, actor.timezone);
      generatedTasksCount = generated.length;
    }

    const progress = await this.getProgressForActor(actor);

    return {
      goal: this.serializeGoal(goal),
      generatedTasksCount,
      progress,
    };
  }

  /**
   * Computes full score planning & recorded exam performance report for the given ID
   * (either User ID or Guest Session ID).
   */
  async getProgressForActor(actor: RequestActor) {
    const [activeGoal, completedAttempts] = await Promise.all([
      this.prisma.studyGoal.findFirst({
        where: { ...ownerWhere(actor), isActive: true },
      }),
      this.prisma.testAttempt.findMany({
        where: {
          ...ownerWhere(actor),
          deletedAt: null,
          status: { in: ['submitted', 'graded'] },
        },
        include: {
          test: {
            select: {
              id: true,
              slug: true,
              title: true,
              skill: true,
              module: true,
              format: true,
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
      }),
    ]);

    const skillsProgress: Record<
      IeltsSkill,
      {
        targetBand: number | null;
        latestBand: number | null;
        bestBand: number | null;
        averageBand: number | null;
        attemptsCount: number;
        gapToTarget: number | null;
        isTargetMet: boolean | null;
      }
    > = {
      reading: {
        targetBand: null,
        latestBand: null,
        bestBand: null,
        averageBand: null,
        attemptsCount: 0,
        gapToTarget: null,
        isTargetMet: null,
      },
      listening: {
        targetBand: null,
        latestBand: null,
        bestBand: null,
        averageBand: null,
        attemptsCount: 0,
        gapToTarget: null,
        isTargetMet: null,
      },
      writing: {
        targetBand: null,
        latestBand: null,
        bestBand: null,
        averageBand: null,
        attemptsCount: 0,
        gapToTarget: null,
        isTargetMet: null,
      },
      speaking: {
        targetBand: null,
        latestBand: null,
        bestBand: null,
        averageBand: null,
        attemptsCount: 0,
        gapToTarget: null,
        isTargetMet: null,
      },
    };

    for (const skill of SKILLS) {
      const skillAttempts = completedAttempts.filter((a) => a.skill === skill);
      const bands = skillAttempts
        .map(effectiveBand)
        .filter((b): b is number => b !== null);

      const targetRaw = activeGoal
        ? skill === 'reading'
          ? activeGoal.targetReadingBand
          : skill === 'listening'
            ? activeGoal.targetListeningBand
            : skill === 'writing'
              ? activeGoal.targetWritingBand
              : activeGoal.targetSpeakingBand
        : null;

      const targetBand =
        targetRaw !== null
          ? Number(targetRaw)
          : activeGoal
            ? Number(activeGoal.targetOverallBand)
            : null;

      const latestBand = bands[0] ?? null;
      const bestBand = bands.length > 0 ? Math.max(...bands) : null;
      const averageBand =
        bands.length > 0
          ? roundToIeltsBand(bands.reduce((acc, b) => acc + b, 0) / bands.length)
          : null;

      const referenceCurrent = averageBand ?? latestBand;
      const gapToTarget =
        targetBand !== null && referenceCurrent !== null
          ? Math.max(0, Math.round((targetBand - referenceCurrent) * 10) / 10)
          : null;

      skillsProgress[skill] = {
        targetBand,
        latestBand,
        bestBand,
        averageBand,
        attemptsCount: skillAttempts.length,
        gapToTarget,
        isTargetMet:
          targetBand !== null && referenceCurrent !== null
            ? referenceCurrent >= targetBand
            : null,
      };
    }

    const currentOverallBand = estimateOverallBand([
      skillsProgress.reading.averageBand,
      skillsProgress.listening.averageBand,
      skillsProgress.writing.averageBand,
      skillsProgress.speaking.averageBand,
    ]);

    const targetOverallBand = activeGoal ? Number(activeGoal.targetOverallBand) : null;
    const overallGap =
      targetOverallBand !== null && currentOverallBand !== null
        ? Math.max(0, Math.round((targetOverallBand - currentOverallBand) * 10) / 10)
        : null;

    // Recommend tests prioritizing the skill with largest gap or least attempts
    const preferredModule: IeltsModule =
      activeGoal?.testModule ??
      (actor.type === 'guest' ? actor.guestSession.testModule : 'academic');

    const activeSkills: IeltsSkill[] = ['reading', 'listening', 'writing'];
    const sortedWeakSkills = [...activeSkills].sort((a, b) => {
      const gapA = skillsProgress[a].gapToTarget ?? (skillsProgress[a].attemptsCount === 0 ? 9 : 0);
      const gapB = skillsProgress[b].gapToTarget ?? (skillsProgress[b].attemptsCount === 0 ? 9 : 0);
      return gapB - gapA;
    });

    const attemptedTestIds = new Set(completedAttempts.map((a) => a.testId));
    const candidateTests = await this.prisma.test.findMany({
      where: {
        isPublished: true,
        skill: { in: activeSkills },
        module: { in: [preferredModule, 'both'] },
        ...(actor.isPro ? {} : { isPremium: false }),
      },
      select: {
        id: true,
        slug: true,
        title: true,
        skill: true,
        module: true,
        format: true,
        difficulty: true,
        durationSeconds: true,
        totalQuestions: true,
      },
      take: 12,
    });

    const recommendedTests = candidateTests
      .sort((a, b) => {
        const unattemptedA = attemptedTestIds.has(a.id) ? 1 : 0;
        const unattemptedB = attemptedTestIds.has(b.id) ? 1 : 0;
        if (unattemptedA !== unattemptedB) return unattemptedA - unattemptedB;
        return sortedWeakSkills.indexOf(a.skill) - sortedWeakSkills.indexOf(b.skill);
      })
      .slice(0, 5);

    return {
      owner: {
        id: actor.userId ?? actor.guestSessionId,
        type: actor.type,
      },
      goal: activeGoal ? this.serializeGoal(activeGoal) : null,
      overall: {
        targetBand: targetOverallBand,
        currentEstimatedBand: currentOverallBand,
        gapToTarget: overallGap,
        isTargetMet:
          targetOverallBand !== null && currentOverallBand !== null
            ? currentOverallBand >= targetOverallBand
            : null,
        totalCompletedAttempts: completedAttempts.length,
      },
      skills: skillsProgress,
      recentResults: completedAttempts.slice(0, 10).map((a) => ({
        attemptId: a.id,
        testId: a.testId,
        testSlug: a.test.slug,
        testTitle: a.test.title,
        skill: a.skill,
        module: a.test.module,
        format: a.test.format,
        correctCount: a.correctCount,
        totalQuestions: a.totalQuestions,
        bandScore: a.bandScore !== null ? Number(a.bandScore) : null,
        effectiveBand: effectiveBand(a),
        timeSpentSeconds: a.timeSpentSeconds,
        submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
      })),
      recommendedTests,
    };
  }

  // ==========================================================================
  // ADAPTIVE STUDY PLAN TASKS
  // ==========================================================================

  private serializeTask(task: {
    id: string;
    goalId: string | null;
    scheduledDate: Date;
    title: string;
    taskType: string;
    skill: IeltsSkill | null;
    targetTestId: string | null;
    targetSectionId: string | null;
    estimatedMinutes: number;
    status: string;
    linkedAttemptId: string | null;
    description: string | null;
    href: string | null;
    phase: string | null;
    completedAt: Date | null;
    createdAt: Date;
    targetTest?: { id: string; slug: string; title: string; skill: IeltsSkill; module: IeltsModule } | null;
  }) {
    return {
      id: task.id,
      goalId: task.goalId,
      scheduledDate: formatStudyDateUtc(task.scheduledDate),
      title: task.title,
      taskType: task.taskType,
      skill: task.skill,
      targetTestId: task.targetTestId,
      targetSectionId: task.targetSectionId,
      targetTest: task.targetTest ?? null,
      estimatedMinutes: task.estimatedMinutes,
      status: task.status,
      linkedAttemptId: task.linkedAttemptId,
      description: task.description,
      href: task.href,
      phase: task.phase,
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      createdAt: task.createdAt.toISOString(),
    };
  }

  async generateAdaptiveTasks(userId: string, timezone: string) {
    const dateCtx = getStudyDateContext(timezone);
    const activeGoal = await this.prisma.studyGoal.findFirst({
      where: { userId, isActive: true },
    });

    const preferredModule = activeGoal?.testModule ?? 'academic';
    const preferredDays = new Set(activeGoal?.preferredStudyDays ?? [1, 2, 3, 4, 5]);
    const maxTasks = Math.min(activeGoal?.weeklyTargetTasks ?? 5, 7);

    const availableTests = await this.prisma.test.findMany({
      where: {
        isPublished: true,
        skill: { in: ['reading', 'listening', 'writing'] },
        module: { in: [preferredModule, 'both'] },
        isPremium: false,
      },
      orderBy: { createdAt: 'asc' },
      take: 10,
    });

    const unreviewedMistakesCount = await this.prisma.mistakeEntry.count({
      where: { userId, status: { not: 'mastered' } },
    });

    // Clear future pending auto-tasks before regenerating
    await this.prisma.studyPlanTask.deleteMany({
      where: {
        userId,
        status: 'pending',
        scheduledDate: { gte: dateCtx.today },
      },
    });

    const tasksToCreate: Prisma.StudyPlanTaskCreateManyInput[] = [];
    let dayOffset = 0;
    let testCursor = 0;

    while (tasksToCreate.length < maxTasks && dayOffset < 14) {
      const candidateDate = addUtcCalendarDays(dateCtx.today, dayOffset);
      dayOffset += 1;

      const weekday = getIsoWeekday(candidateDate);
      if (!preferredDays.has(weekday) && preferredDays.size > 0) {
        continue;
      }

      if (tasksToCreate.length === 1 && unreviewedMistakesCount > 0) {
        tasksToCreate.push({
          userId,
          goalId: activeGoal?.id ?? null,
          scheduledDate: candidateDate,
          title: `Review ${Math.min(unreviewedMistakesCount, 10)} Mistake Bank Questions`,
          taskType: 'review_mistakes',
          skill: 'reading',
          estimatedMinutes: 20,
          status: 'pending',
        });
        continue;
      }

      const targetTest = availableTests[testCursor % Math.max(1, availableTests.length)];
      testCursor += 1;

      if (targetTest) {
        tasksToCreate.push({
          userId,
          goalId: activeGoal?.id ?? null,
          scheduledDate: candidateDate,
          title: `${targetTest.format === 'full_test' ? 'Full Mock' : 'Practice'}: ${targetTest.title}`,
          taskType: targetTest.format === 'full_test' ? 'mock_test' : 'single_section',
          skill: targetTest.skill,
          targetTestId: targetTest.id,
          estimatedMinutes: Math.max(15, Math.round(targetTest.durationSeconds / 60)),
          status: 'pending',
        });
      } else {
        tasksToCreate.push({
          userId,
          goalId: activeGoal?.id ?? null,
          scheduledDate: candidateDate,
          title: 'Daily IELTS Academic Vocabulary & Reading Drill',
          taskType: 'vocab_review',
          skill: 'reading',
          estimatedMinutes: 20,
          status: 'pending',
        });
      }
    }

    if (tasksToCreate.length > 0) {
      await this.prisma.studyPlanTask.createMany({ data: tasksToCreate });
    }

    return this.listTasks(userId, timezone, {});
  }

  async listTasks(userId: string, timezone: string, query: ListStudyTasksQuery) {
    const dateCtx = getStudyDateContext(timezone);
    const fromDate = query.from
      ? parseStudyDateUtc(query.from)
      : addUtcCalendarDays(dateCtx.today, -7);
    const toDate = query.to
      ? parseStudyDateUtc(query.to)
      : addUtcCalendarDays(dateCtx.today, 14);

    const tasks = await this.prisma.studyPlanTask.findMany({
      where: {
        userId,
        scheduledDate: { gte: fromDate, lte: toDate },
        ...(query.status ? { status: query.status } : {}),
      },
      include: {
        targetTest: {
          select: {
            id: true,
            slug: true,
            title: true,
            skill: true,
            module: true,
          },
        },
      },
      orderBy: [{ scheduledDate: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    return tasks.map((t) => this.serializeTask(t));
  }

  async createTask(userId: string, dto: CreateStudyTaskDto) {
    const activeGoal = await this.prisma.studyGoal.findFirst({
      where: { userId, isActive: true },
    });

    let resolvedTestId: string | null = null;
    if (dto.targetTestId) {
      const test = await this.prisma.test.findFirst({
        where: isUuid(dto.targetTestId)
          ? { id: dto.targetTestId }
          : { slug: dto.targetTestId },
      });
      if (!test) {
        throw new BadRequestException(`Target test "${dto.targetTestId}" not found`);
      }
      resolvedTestId = test.id;
    }

    const created = await this.prisma.studyPlanTask.create({
      data: {
        userId,
        goalId: activeGoal?.id ?? null,
        scheduledDate: parseStudyDateUtc(dto.scheduledDate),
        title: dto.title.trim(),
        taskType: dto.taskType,
        skill: dto.skill ?? null,
        targetTestId: resolvedTestId,
        targetSectionId: dto.targetSectionId ?? null,
        estimatedMinutes: dto.estimatedMinutes ?? 20,
        status: 'pending',
      },
      include: {
        targetTest: {
          select: {
            id: true,
            slug: true,
            title: true,
            skill: true,
            module: true,
          },
        },
      },
    });

    return this.serializeTask(created);
  }

  async updateTask(userId: string, timezone: string, taskId: string, dto: UpdateStudyTaskDto) {
    const existing = await this.prisma.studyPlanTask.findUnique({
      where: { id: taskId },
    });
    if (!existing) {
      throw new NotFoundException('Study plan task not found');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this study plan task');
    }

    const now = new Date();
    const dateCtx = getStudyDateContext(timezone, now);
    const transitioningToCompleted =
      dto.status === 'completed' && existing.status !== 'completed';

    const updated = await this.prisma.$transaction(async (tx) => {
      const task = await tx.studyPlanTask.update({
        where: { id: taskId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.scheduledDate !== undefined
            ? { scheduledDate: parseStudyDateUtc(dto.scheduledDate) }
            : {}),
          ...(dto.estimatedMinutes !== undefined
            ? { estimatedMinutes: dto.estimatedMinutes }
            : {}),
          ...(dto.status !== undefined
            ? {
                status: dto.status,
                completedAt: dto.status === 'completed' ? now : null,
              }
            : {}),
        },
        include: {
          targetTest: {
            select: {
              id: true,
              slug: true,
              title: true,
              skill: true,
              module: true,
            },
          },
        },
      });

      if (existing.status === 'completed' && dto.status && dto.status !== 'completed') {
        const doneOn = getStudyDateContext(timezone, existing.completedAt ?? now).today;
        await tx.dailyStudyLog.updateMany({
          where: { userId, studyDate: doneOn, tasksCompleted: { gt: 0 } },
          data: { tasksCompleted: { decrement: 1 } },
        });
      }

      if (transitioningToCompleted) {
        await tx.dailyStudyLog.upsert({
          where: {
            userId_studyDate: {
              userId,
              studyDate: dateCtx.today,
            },
          },
          update: {
            tasksCompleted: { increment: 1 },
          },
          create: {
            userId,
            studyDate: dateCtx.today,
            tasksCompleted: 1,
          },
        });
      }

      return task;
    });

    return this.serializeTask(updated);
  }

  async deleteTask(userId: string, taskId: string) {
    const existing = await this.prisma.studyPlanTask.findUnique({
      where: { id: taskId },
    });
    if (!existing) {
      throw new NotFoundException('Study plan task not found');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this study plan task');
    }

    await this.prisma.studyPlanTask.delete({ where: { id: taskId } });
    return { deleted: true, id: taskId };
  }

  // ==========================================================================
  // ACTIVE TIME HEARTBEAT, DAILY HEATMAP & STREAK FREEZE ENGINE
  // ==========================================================================

  async recordHeartbeat(userId: string, timezone: string, dto: StudyHeartbeatDto) {
    const now = new Date();
    const dateCtx = getStudyDateContext(timezone, now);
    const deltaSeconds = Math.min(Math.max(dto.elapsedSeconds ?? 30, 1), 300);

    return this.prisma.$transaction(async (tx) => {
      let session =
        dto.sessionId && isUuid(dto.sessionId)
          ? await tx.studySession.findFirst({
              where: { id: dto.sessionId, userId },
            })
          : null;

      if (session) {
        session = await tx.studySession.update({
          where: { id: session.id },
          data: {
            lastHeartbeatAt: now,
            durationSeconds: { increment: deltaSeconds },
          },
        });
      } else {
        session = await tx.studySession.create({
          data: {
            userId,
            studyDate: dateCtx.today,
            activityType: dto.activityType,
            skill: dto.skill ?? null,
            referenceId: dto.referenceId && isUuid(dto.referenceId) ? dto.referenceId : null,
            startedAt: now,
            lastHeartbeatAt: now,
            durationSeconds: deltaSeconds,
          },
        });
      }

      const activeGoal = await tx.studyGoal.findFirst({
        where: { userId, isActive: true },
      });
      const targetMinutes = activeGoal?.dailyTargetMinutes ?? 30;

      const existingLog = await tx.dailyStudyLog.findUnique({
        where: {
          userId_studyDate: {
            userId,
            studyDate: dateCtx.today,
          },
        },
      });

      const nextStudySeconds = (existingLog?.studySeconds ?? 0) + deltaSeconds;
      const isGoalMet = nextStudySeconds >= targetMinutes * 60;

      const log = await tx.dailyStudyLog.upsert({
        where: {
          userId_studyDate: {
            userId,
            studyDate: dateCtx.today,
          },
        },
        update: {
          studySeconds: nextStudySeconds,
          checkInCount: { increment: 1 },
          isGoalMet,
        },
        create: {
          userId,
          studyDate: dateCtx.today,
          targetMinutesSnapshot: targetMinutes,
          studySeconds: nextStudySeconds,
          checkInCount: 1,
          isGoalMet,
        },
      });

      const profile = await tx.userProfile.findUnique({
        where: { userId },
      });

      const streak = streakAfterVisit(
        profile ?? { currentStreak: 0, longestStreak: 0, lastStudyDate: null },
        dateCtx.today,
      );
      if (profile) {
        // Total practice time comes from submitted attempts only, so it is not added here too.
        await tx.userProfile.update({ where: { userId }, data: streak });
      }

      return {
        sessionId: session.id,
        studyDate: dateCtx.todayStr,
        sessionDurationSeconds: session.durationSeconds,
        todayStudySeconds: log.studySeconds,
        targetMinutes,
        isGoalMet: log.isGoalMet,
        streak: {
          currentStreak: streak.currentStreak,
          longestStreak: streak.longestStreak,
          streakFreezeCount: profile?.streakFreezeCount ?? 0,
          // A missed day starts the streak again; freezes are not spent.
          usedFreezeYesterday: false,
        },
      };
    });
  }

  async getHeatmapAndStreak(userId: string, timezone: string, days = 90) {
    const dateCtx = getStudyDateContext(timezone);
    const clampedDays = Math.min(Math.max(days, 7), 365);
    const startDate = addUtcCalendarDays(dateCtx.today, -(clampedDays - 1));

    const [profile, logs] = await Promise.all([
      this.prisma.userProfile.findUnique({ where: { userId } }),
      this.prisma.dailyStudyLog.findMany({
        where: {
          userId,
          studyDate: { gte: startDate, lte: dateCtx.today },
        },
        orderBy: { studyDate: 'asc' },
      }),
    ]);

    return {
      timezone: dateCtx.timezone,
      today: dateCtx.todayStr,
      streak: {
        currentStreak: profile ? liveStreak(profile, dateCtx.today) : 0,
        longestStreak: profile?.longestStreak ?? 0,
        streakFreezeCount: profile?.streakFreezeCount ?? 0,
        totalStudySeconds: profile?.totalStudySeconds ?? 0,
        lastStudyDate: profile?.lastStudyDate ? formatStudyDateUtc(profile.lastStudyDate) : null,
      },
      days: logs.map((l) => ({
        date: formatStudyDateUtc(l.studyDate),
        studySeconds: l.studySeconds,
        studyMinutes: Math.round((l.studySeconds / 60) * 10) / 10,
        targetMinutes: l.targetMinutesSnapshot,
        tasksCompleted: l.tasksCompleted,
        attemptsCompleted: l.attemptsCompleted,
        isGoalMet: l.isGoalMet,
        usedStreakFreeze: l.usedStreakFreeze,
      })),
    };
  }
}
