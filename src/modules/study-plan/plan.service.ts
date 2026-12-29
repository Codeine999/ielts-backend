import { startBand } from '../../common/utils/cefr.util';
import { Prisma, type IeltsSkill, type StudyGoal } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { BadRequestException, NotFoundException } from '../../common/exceptions/http.exception';
import {
  addUtcCalendarDays,
  formatStudyDateUtc,
  getDateStringInTimezone,
  getIsoWeekday,
  getStudyDateContext,
} from '../../common/utils/timezone.util';
import {
  bandAfter,
  minutesPerDay,
  PLAN_MONTHS,
  planEnd,
  planPhases,
  positionAfter,
  studyDates,
  studyHoursNeeded,
  verdictFor,
} from './plan-calculator';
import { generatePlan, type CatalogTest, type PlanInput, type PlannedTask } from './plan-generator';
import type { StudyPlanDto } from './dto/study-plan.dto';

type PlanGoal = StudyGoal & Required<{ [K in 'startLevel' | 'durationMonths' | 'startDate' | 'endDate' | 'hoursNeeded']: NonNullable<StudyGoal[K]> }>;

const CURVE_STEPS = 12;

export class PlanService {
  constructor(private readonly prisma: PrismaService) {}

  /** Works without an account: nothing is stored. */
  async preview(timezone: string, dto: StudyPlanDto) {
    const { today } = getStudyDateContext(timezone);
    const end = planEnd(today, dto.months);
    const input = this.toInput(dto);
    const tasks = generatePlan(input, { start: today, end }, await this.readingTests());
    const hoursNeeded = studyHoursNeeded(dto.startLevel, dto.targetBand);
    const days = studyDates(today, end, dto.studyDays).length;
    const hoursAvailable = Math.round((days * dto.dailyMinutes) / 60);
    const firstWeekEnd = addUtcCalendarDays(today, 6);

    return {
      startDate: formatStudyDateUtc(today),
      endDate: formatStudyDateUtc(end),
      startBand: startBand(dto.startLevel),
      hoursNeeded,
      hoursAvailable,
      studyDaysCount: days,
      verdict: verdictFor(hoursAvailable, hoursNeeded),
      reachableBand: bandAfter(dto.startLevel, hoursAvailable),
      options: PLAN_MONTHS.map((months) => ({
        months,
        minutesPerDay: minutesPerDay(
          hoursNeeded,
          studyDates(today, planEnd(today, months), dto.studyDays).length,
        ),
      })),
      ...this.describe(dto.startLevel, today, end, hoursNeeded, hoursAvailable),
      skills: this.minutesBySkill(tasks.map((t) => ({ ...t, status: 'pending' }))),
      firstWeek: tasks.filter((t) => t.scheduledDate <= firstWeekEnd).map((t) => this.serialize(t)),
    };
  }

  async create(userId: string, timezone: string, dto: StudyPlanDto) {
    const { today } = getStudyDateContext(timezone);
    const end = planEnd(today, dto.months);
    const input = this.toInput(dto);
    const [tests, doneKeys] = await Promise.all([this.readingTests(), this.doneKeys(userId)]);
    const tasks = generatePlan(input, { start: today, end }, tests, doneKeys);

    await this.prisma.$transaction(
      async (tx) => {
        await tx.studyGoal.updateMany({ where: { userId, isActive: true }, data: { isActive: false } });
        const goal = await tx.studyGoal.create({
          data: {
            userId,
            testModule: dto.testModule,
            targetOverallBand: dto.targetBand,
            dailyTargetMinutes: dto.dailyMinutes,
            weeklyTargetTasks: dto.studyDays.length,
            preferredStudyDays: dto.studyDays,
            startLevel: dto.startLevel,
            durationMonths: dto.months,
            startDate: today,
            endDate: end,
            focusSkills: dto.focusSkills,
            hoursNeeded: studyHoursNeeded(dto.startLevel, dto.targetBand),
          },
        });
        const profile = { testModule: dto.testModule, targetBand: dto.targetBand };
        await tx.userProfile.upsert({ where: { userId }, update: profile, create: { userId, ...profile } });
        await this.replaceUpcoming(tx, userId, goal.id, { today, from: today }, tasks);
      },
      { timeout: 20_000 },
    );
    return this.get(userId, timezone);
  }

  /** Lays the rest of the plan out again from today, after missed days or a new daily time. */
  async replan(userId: string, timezone: string) {
    const goal = await this.activePlan(userId);
    if (!goal) throw new NotFoundException('No active study plan');
    const { today } = getStudyDateContext(timezone);
    if (today > goal.endDate) throw new BadRequestException('This study plan has already ended');
    const [tests, doneKeys] = await Promise.all([this.readingTests(), this.doneKeys(userId)]);
    // Today counts as used once something in it is done, so finished work is not scheduled twice.
    const startedToday = await this.prisma.studyPlanTask.count({
      where: { userId, scheduledDate: today, status: 'completed' },
    });
    const from = startedToday > 0 ? addUtcCalendarDays(today, 1) : today;
    const tasks = generatePlan(
      {
        startLevel: goal.startLevel,
        targetBand: Number(goal.targetOverallBand),
        testModule: goal.testModule,
        dailyMinutes: goal.dailyTargetMinutes,
        studyDays: goal.preferredStudyDays,
        focusSkills: goal.focusSkills,
      },
      { start: goal.startDate, end: goal.endDate, from },
      tests,
      doneKeys,
    );
    await this.prisma.$transaction((tx) => this.replaceUpcoming(tx, userId, goal.id, { today, from }, tasks), {
      timeout: 20_000,
    });
    return this.get(userId, timezone);
  }

  /** The active plan with progress, or null when the learner has not made one. */
  async get(userId: string, timezone: string) {
    const goal = await this.activePlan(userId);
    if (!goal) return null;
    const { today, todayStr } = getStudyDateContext(timezone);
    const tasks = await this.prisma.studyPlanTask.findMany({
      where: { goalId: goal.id },
      select: { scheduledDate: true, estimatedMinutes: true, status: true, skill: true, taskType: true, completedAt: true },
    });
    const minutes = (list: typeof tasks) => list.reduce((sum, t) => sum + t.estimatedMinutes, 0);
    const completed = tasks.filter((t) => t.status === 'completed');
    const pending = tasks.filter((t) => t.status === 'pending');
    const upcoming = pending.filter((t) => t.scheduledDate >= today);
    const doneDates = new Set(
      completed.flatMap((t) => (t.completedAt ? [getDateStringInTimezone(t.completedAt, timezone)] : [])),
    );
    const hoursDone = minutes(completed) / 60;
    const hoursExpected = hoursDone + minutes(upcoming) / 60;

    return {
      id: goal.id,
      startLevel: goal.startLevel,
      startBand: startBand(goal.startLevel),
      targetBand: Number(goal.targetOverallBand),
      testModule: goal.testModule,
      months: goal.durationMonths,
      dailyMinutes: goal.dailyTargetMinutes,
      studyDays: goal.preferredStudyDays,
      focusSkills: goal.focusSkills,
      startDate: formatStudyDateUtc(goal.startDate),
      endDate: formatStudyDateUtc(goal.endDate),
      today: todayStr,
      hoursNeeded: goal.hoursNeeded,
      hoursAvailable: Math.round(hoursExpected),
      hoursDone: Math.round(hoursDone * 10) / 10,
      verdict: verdictFor(hoursExpected, goal.hoursNeeded),
      reachableBand: bandAfter(goal.startLevel, hoursExpected),
      position: positionAfter(goal.startLevel, hoursDone),
      ...this.describe(goal.startLevel, goal.startDate, goal.endDate, goal.hoursNeeded, hoursExpected),
      skills: this.minutesBySkill(tasks),
      tasksDone: completed.length,
      tasksTotal: completed.length + pending.length,
      overdue: pending.length - upcoming.length,
      streak: this.streak(goal, today, doneDates),
    };
  }

  /** Study days in a row with at least one finished task. Rest days, and today until it ends, never break it. */
  private streak(goal: PlanGoal, today: Date, doneDates: Set<string>) {
    let streak = 0;
    for (let date = today; date >= goal.startDate; date = addUtcCalendarDays(date, -1)) {
      if (doneDates.has(formatStudyDateUtc(date))) streak += 1;
      else if (date < today && goal.preferredStudyDays.includes(getIsoWeekday(date))) break;
    }
    return streak;
  }

  private async activePlan(userId: string) {
    const goal = await this.prisma.studyGoal.findFirst({
      where: { userId, isActive: true, startLevel: { not: null }, endDate: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
    return goal as PlanGoal | null;
  }

  private async replaceUpcoming(
    tx: Prisma.TransactionClient,
    userId: string,
    goalId: string,
    { today, from }: { today: Date; from: Date },
    tasks: PlannedTask[],
  ) {
    const generated = { userId, status: 'pending', contentKey: { not: null } } as const;
    await tx.studyPlanTask.deleteMany({ where: { ...generated, scheduledDate: { gte: from } } });
    await tx.studyPlanTask.updateMany({
      where: { ...generated, scheduledDate: { lt: today } },
      data: { status: 'skipped' },
    });
    await tx.studyPlanTask.createMany({ data: tasks.map((task) => ({ ...task, userId, goalId })) });
  }

  private async doneKeys(userId: string) {
    const rows = await this.prisma.studyPlanTask.findMany({
      where: { userId, status: 'completed', contentKey: { not: null } },
      select: { contentKey: true },
      distinct: ['contentKey'],
    });
    return new Set(rows.map((r) => r.contentKey!));
  }

  private readingTests(): Promise<CatalogTest[]> {
    return this.prisma.test.findMany({
      where: { isPublished: true, isPremium: false, skill: 'reading' },
      select: {
        id: true,
        slug: true,
        title: true,
        module: true,
        sections: { select: { id: true, title: true, sectionNumber: true }, orderBy: { sectionNumber: 'asc' } },
      },
    });
  }

  private toInput({ startLevel, targetBand, testModule, dailyMinutes, studyDays, focusSkills }: StudyPlanDto): PlanInput {
    return { startLevel, targetBand, testModule, dailyMinutes, studyDays, focusSkills };
  }

  /** Phases with the band expected at the end of each, and the line for the chart. */
  private describe(level: PlanGoal['startLevel'], start: Date, end: Date, hoursNeeded: number, hoursAvailable: number) {
    const total = end.getTime() - start.getTime();
    const hoursAt = (date: Date) => (hoursAvailable * (date.getTime() - start.getTime())) / total;
    return {
      targetPosition: positionAfter(level, hoursNeeded),
      phases: planPhases(level, start, end).map(({ key, startDate, endDate }) => ({
        key,
        startDate: formatStudyDateUtc(startDate),
        endDate: formatStudyDateUtc(endDate),
        expectedBand: bandAfter(level, hoursAt(endDate)),
      })),
      curve: Array.from({ length: CURVE_STEPS + 1 }, (_, i) => {
        const date = new Date(start.getTime() + (total * i) / CURVE_STEPS);
        return {
          date: formatStudyDateUtc(date),
          position: positionAfter(level, (hoursAvailable * i) / CURVE_STEPS),
          band: bandAfter(level, (hoursAvailable * i) / CURVE_STEPS),
        };
      }),
    };
  }

  private minutesBySkill(tasks: { skill: IeltsSkill | null; taskType: string; estimatedMinutes: number; status: string }[]) {
    const totals = new Map<string, { minutes: number; doneMinutes: number }>();
    for (const task of tasks) {
      if (task.status === 'skipped') continue;
      const key = task.skill ?? (task.taskType === 'review_mistakes' ? 'review' : task.taskType === 'vocab_review' ? 'vocabulary' : 'grammar');
      const total = totals.get(key) ?? { minutes: 0, doneMinutes: 0 };
      total.minutes += task.estimatedMinutes;
      if (task.status === 'completed') total.doneMinutes += task.estimatedMinutes;
      totals.set(key, total);
    }
    return [...totals].map(([key, total]) => ({ key, ...total })).sort((a, b) => b.minutes - a.minutes);
  }

  private serialize({ scheduledDate, targetTestId, targetSectionId, contentKey, sortOrder, ...task }: PlannedTask) {
    return { ...task, id: `${formatStudyDateUtc(scheduledDate)}-${sortOrder}`, scheduledDate: formatStudyDateUtc(scheduledDate), status: 'pending' };
  }
}
