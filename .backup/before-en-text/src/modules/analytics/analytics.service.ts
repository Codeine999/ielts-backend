import type { IeltsSkill } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import type { RequestActor } from '../../common/guards/auth.guard';
import { effectiveBand, estimateOverallBand, roundToIeltsBand } from '../../common/utils/band-calculator.util';
import { ownerWhere } from '../../common/utils/owner.util';

export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(actor: RequestActor) {
    const [attempts, activeGoal] = await Promise.all([
      this.prisma.testAttempt.findMany({
        where: {
          ...ownerWhere(actor),
          deletedAt: null,
          status: { in: ['submitted', 'graded'] },
        },
        include: {
          test: { select: { module: true } },
        },
        orderBy: { submittedAt: 'asc' },
      }),
      this.prisma.studyGoal.findFirst({
        where: { ...ownerWhere(actor), isActive: true },
      }),
    ]);

    const skills: readonly IeltsSkill[] = ['reading', 'listening', 'writing', 'speaking'];
    const bySkill: Record<
      IeltsSkill,
      {
        attempts: number;
        averageBand: number | null;
        bestBand: number | null;
        latestBand: number | null;
      }
    > = {
      reading: { attempts: 0, averageBand: null, bestBand: null, latestBand: null },
      listening: { attempts: 0, averageBand: null, bestBand: null, latestBand: null },
      writing: { attempts: 0, averageBand: null, bestBand: null, latestBand: null },
      speaking: { attempts: 0, averageBand: null, bestBand: null, latestBand: null },
    };

    let totalTimeSpentSeconds = 0;
    for (const a of attempts) {
      totalTimeSpentSeconds += a.timeSpentSeconds;
    }

    for (const sk of skills) {
      const list = attempts.filter((a) => a.skill === sk);
      const bands = list
        .map((a) => effectiveBand(a))
        .filter((b): b is number => b !== null);
      bySkill[sk] = {
        attempts: list.length,
        averageBand:
          bands.length > 0
            ? roundToIeltsBand(bands.reduce((x, y) => x + y, 0) / bands.length)
            : null,
        bestBand: bands.length > 0 ? Math.max(...bands) : null,
        latestBand: bands.length > 0 ? bands[bands.length - 1]! : null,
      };
    }

    const estimatedOverall = estimateOverallBand([
      bySkill.reading.averageBand,
      bySkill.listening.averageBand,
      bySkill.writing.averageBand,
      bySkill.speaking.averageBand,
    ]);

    return {
      totalCompletedAttempts: attempts.length,
      totalTimeSpentSeconds,
      estimatedOverallBand: estimatedOverall,
      targetOverallBand: activeGoal ? Number(activeGoal.targetOverallBand) : null,
      skills: bySkill,
    };
  }

  async getTrends(actor: RequestActor, skill?: IeltsSkill) {
    const attempts = await this.prisma.testAttempt.findMany({
      where: {
        ...ownerWhere(actor),
          deletedAt: null,
        status: { in: ['submitted', 'graded'] },
        ...(skill ? { skill } : {}),
      },
      include: {
        test: { select: { id: true, slug: true, title: true, module: true, format: true } },
      },
      orderBy: { submittedAt: 'asc' },
    });

    return attempts.map((a) => ({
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
      submittedAt: a.submittedAt ? a.submittedAt.toISOString() : a.startedAt.toISOString(),
    }));
  }

  async getQuestionTypeAccuracy(actor: RequestActor, skill?: IeltsSkill) {
    const answers = await this.prisma.attemptAnswer.findMany({
      where: {
        isCorrect: { not: null },
        attempt: {
          ...ownerWhere(actor),
          deletedAt: null,
          status: { in: ['submitted', 'graded'] },
          ...(skill ? { skill } : {}),
        },
      },
      include: {
        question: { select: { questionType: true } },
        attempt: { select: { skill: true } },
      },
    });

    const buckets = new Map<string, { skill: IeltsSkill; questionType: string; correct: number; total: number }>();
    for (const ans of answers) {
      const { questionType } = ans.question;
      const { skill: answered } = ans.attempt;
      const key = `${answered}:${questionType}`;
      const entry = buckets.get(key) ?? { skill: answered, questionType, correct: 0, total: 0 };
      entry.total += 1;
      if (ans.isCorrect) entry.correct += 1;
      buckets.set(key, entry);
    }

    return Array.from(buckets.values())
      .map((stats) => ({
        ...stats,
        accuracyPercent:
          stats.total > 0 ? Math.round((stats.correct / stats.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => a.accuracyPercent - b.accuracyPercent);
  }
}
