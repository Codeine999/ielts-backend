import type { CefrLevel, PlacementAttempt } from '../../generated/prisma/client';
import { ConflictException } from '../../common/exceptions/http.exception';
import type { RequestActor } from '../../common/guards/auth.guard';
import { bandAtPosition } from '../../common/utils/cefr.util';
import { ownerData, ownerWhere } from '../../common/utils/owner.util';
import type { PrismaService } from '../../database/prisma.service';
import type { SubmitPlacementDto } from './dto/placement.dto';
import {
  PLACEMENT_ITEMS,
  PLACEMENT_MINUTES,
  PLACEMENT_TEXTS,
  PLACEMENT_VERSION,
  SELF_RATED_SKILLS,
  type PlacementArea,
  type SelfRatedSkill,
} from './placement-content';
import { scorePlacement, type AreaResult } from './placement-scoring';

export class PlacementService {
  constructor(private readonly prisma: PrismaService) {}

  /** The paper, without answers. */
  getPaper() {
    return {
      version: PLACEMENT_VERSION,
      minutes: PLACEMENT_MINUTES,
      texts: PLACEMENT_TEXTS,
      items: PLACEMENT_ITEMS.map(({ id, area, text, prompt, options }) => ({ id, area, text, prompt, options })),
      selfRatedSkills: SELF_RATED_SKILLS,
    };
  }

  async submit(actor: RequestActor, dto: SubmitPlacementDto) {
    if (dto.version !== PLACEMENT_VERSION)
      throw new ConflictException('The placement test has changed, load it again', undefined, 'PLACEMENT_OUTDATED');
    const { estimatedBand: _, correct, total, ...score } = scorePlacement(PLACEMENT_ITEMS, dto.answers);
    const saved = await this.prisma.placementAttempt.create({
      data: {
        ...ownerData(actor),
        ...score,
        version: dto.version,
        answers: dto.answers,
        selfAssessment: dto.selfAssessment,
        timeSpentSeconds: dto.timeSpentSeconds,
        correctCount: correct,
        totalQuestions: total,
      },
    });
    return this.serialize(saved);
  }

  async getLatest(actor: RequestActor) {
    const latest = await this.prisma.placementAttempt.findFirst({
      where: ownerWhere(actor),
      orderBy: { createdAt: 'desc' },
    });
    return latest && this.serialize(latest);
  }

  private serialize(attempt: PlacementAttempt) {
    const answers = attempt.answers as Record<string, number>;
    const position = Number(attempt.position);
    return {
      id: attempt.id,
      createdAt: attempt.createdAt.toISOString(),
      level: attempt.level,
      lowLevel: attempt.lowLevel,
      highLevel: attempt.highLevel,
      position,
      estimatedBand: bandAtPosition(position),
      correct: attempt.correctCount,
      total: attempt.totalQuestions,
      areas: attempt.areas as unknown as Record<PlacementArea, AreaResult>,
      selfAssessment: attempt.selfAssessment as Partial<Record<SelfRatedSkill, CefrLevel>>,
      review:
        attempt.version === PLACEMENT_VERSION
          ? PLACEMENT_ITEMS.map(({ id, level, answer, why }) => ({ id, level, answer, why, chosen: answers[id] ?? null }))
          : null,
    };
  }
}

export type PlacementResult = NonNullable<Awaited<ReturnType<PlacementService['getLatest']>>>;
