import type { Prisma } from '../../../../generated/prisma/client';
import type { RequestActor } from '../../../../common/guards/auth.guard';
import { streakAfterVisit } from '../../../../common/utils/study-stats.util';
import { addUtcCalendarDays, getStudyDateContext } from '../../../../common/utils/timezone.util';
import type { AttemptWithDetails } from './attempt.types';

/** After a submit: the day's study log, the streak and the plan task that asked for this test. */
export async function recordStudyProgress(
  tx: Prisma.TransactionClient,
  actor: Extract<RequestActor, { type: 'user' }>,
  attempt: AttemptWithDetails,
  countedSeconds: number,
  now: Date,
) {
  const dateCtx = getStudyDateContext(actor.timezone, now);
  const activeGoal = await tx.studyGoal.findFirst({
    where: { userId: actor.userId, isActive: true },
  });
  const dailyTargetMinutes = activeGoal?.dailyTargetMinutes ?? 30;

  // Auto-complete the StudyPlanTask that asked for this test or section
  const doneSections = attempt.test.sections
    .filter((_, index) => attempt.selectedParts.includes(index))
    .map((section) => section.id);
  const isWholeTest = doneSections.length === attempt.test.sections.length;
  const matchingTask = await tx.studyPlanTask.findFirst({
    where: {
      userId: actor.userId,
      status: 'pending',
      targetTestId: attempt.testId,
      scheduledDate: { lte: addUtcCalendarDays(dateCtx.today, 7) },
      OR: [
        { targetSectionId: { in: doneSections } },
        ...(isWholeTest ? [{ targetSectionId: null }] : []),
      ],
    },
    orderBy: { scheduledDate: 'asc' },
  });

  let tasksCompletedDelta = 0;
  if (matchingTask) {
    await tx.studyPlanTask.update({
      where: { id: matchingTask.id },
      data: {
        status: 'completed',
        linkedAttemptId: attempt.id,
        completedAt: now,
      },
    });
    tasksCompletedDelta = 1;
  }

  const existingLog = await tx.dailyStudyLog.findUnique({
    where: {
      userId_studyDate: {
        userId: actor.userId,
        studyDate: dateCtx.today,
      },
    },
  });

  const nextStudySeconds = (existingLog?.studySeconds ?? 0) + countedSeconds;
  const isGoalMet = nextStudySeconds >= dailyTargetMinutes * 60;

  await tx.dailyStudyLog.upsert({
    where: {
      userId_studyDate: {
        userId: actor.userId,
        studyDate: dateCtx.today,
      },
    },
    update: {
      studySeconds: nextStudySeconds,
      attemptsCompleted: { increment: 1 },
      ...(tasksCompletedDelta > 0
        ? { tasksCompleted: { increment: tasksCompletedDelta } }
        : {}),
      isGoalMet,
    },
    create: {
      userId: actor.userId,
      studyDate: dateCtx.today,
      targetMinutesSnapshot: dailyTargetMinutes,
      studySeconds: nextStudySeconds,
      attemptsCompleted: 1,
      tasksCompleted: tasksCompletedDelta,
      checkInCount: 1,
      isGoalMet,
    },
  });

  const profile = await tx.userProfile.findUnique({
    where: { userId: actor.userId },
  });
  if (profile) {
    await tx.userProfile.update({
      where: { userId: actor.userId },
      data: {
        totalStudySeconds: { increment: countedSeconds },
        ...streakAfterVisit(profile, dateCtx.today),
      },
    });
  }
}
