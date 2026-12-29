import type { RequestActor } from '../../common/guards/auth.guard';
import { effectiveBand } from '../../common/utils/band-calculator.util';
import { ownerWhere } from '../../common/utils/owner.util';
import { HEURISTIC_MODELS } from '../../common/utils/rubric-grader.util';
import { NOT_ATTEMPTED_MODEL } from '../../common/utils/task-grading.util';
import type { PrismaService } from '../../database/prisma.service';
import {
  buildProfile,
  rankQuestionTypes,
  type PlacementEvidence,
  type ProfileEvidence,
  type TypeAccuracy,
} from './skill-profile.calculator';

/** What this feature needs from others. The module file decides who provides it. */
export interface SkillProfileSources {
  latestPlacement(actor: RequestActor): Promise<PlacementEvidence | null>;
  questionTypeAccuracy(actor: RequestActor): Promise<TypeAccuracy[]>;
}

export class SkillProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sources: SkillProfileSources,
  ) {}

  /**
   * Finished attempts that measure a skill. Writing and Speaking count only when a real grader
   * scored every task: the built-in rule-based estimate looks at length and connectors, not quality.
   */
  private findMeasuringAttempts(actor: RequestActor) {
    return this.prisma.testAttempt.findMany({
      where: {
        ...ownerWhere(actor),
        deletedAt: null,
        status: { in: ['submitted', 'graded'] },
        submittedAt: { not: null },
        OR: [
          { skill: { in: ['reading', 'listening'] } },
          {
            submissions: {
              // A paper handed in entirely blank was never seen by a grader.
              some: { aiModel: { notIn: [...HEURISTIC_MODELS, NOT_ATTEMPTED_MODEL] } },
              every: { gradedAt: { not: null }, aiModel: { notIn: [...HEURISTIC_MODELS] } },
            },
          },
        ],
      },
      include: { test: { select: { module: true } } },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    });
  }

  async getProfile(actor: RequestActor) {
    const [attempts, goal, placement, types] = await Promise.all([
      this.findMeasuringAttempts(actor),
      this.prisma.studyGoal.findFirst({ where: { ...ownerWhere(actor), isActive: true } }),
      this.sources.latestPlacement(actor),
      this.sources.questionTypeAccuracy(actor),
    ]);
    const evidence: ProfileEvidence = {
      attempts: attempts.flatMap((a) => {
        const band = effectiveBand(a);
        return band === null || !a.submittedAt ? [] : [{ ...a, band, submittedAt: a.submittedAt }];
      }),
      placement,
      targets: {},
    };
    const overall = goal && Number(goal.targetOverallBand);
    if (goal && overall)
      evidence.targets = {
        reading: Number(goal.targetReadingBand ?? overall),
        listening: Number(goal.targetListeningBand ?? overall),
        writing: Number(goal.targetWritingBand ?? overall),
        speaking: Number(goal.targetSpeakingBand ?? overall),
        // IELTS gives no separate score for these two, so they follow the overall target
        grammar: overall,
        vocabulary: overall,
      };
    return { targetBand: overall, ...buildProfile(evidence), ...rankQuestionTypes(types) };
  }
}
