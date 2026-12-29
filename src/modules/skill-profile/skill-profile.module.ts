import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { AnalyticsService } from '../analytics/analytics.service';
import { createPlacementService } from '../placement/placement.module';
import { createSkillProfileController } from './skill-profile.controller';
import { SkillProfileService } from './skill-profile.service';

/** The only file here that knows other features. */
export function createSkillProfileModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  const placement = createPlacementService(prisma);
  const analytics = new AnalyticsService(prisma);
  const service = new SkillProfileService(prisma, {
    latestPlacement: (actor) => placement.getLatest(actor),
    questionTypeAccuracy: (actor) => analytics.getQuestionTypeAccuracy(actor),
  });
  return createSkillProfileController(service, guards);
}
