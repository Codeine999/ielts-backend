import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { StudyPlanService } from './study-plan.service';
import { PlanService } from './plan.service';
import { createStudyPlanController } from './study-plan.controller';

export function createStudyPlanModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  return createStudyPlanController(new StudyPlanService(prisma), new PlanService(prisma), guards);
}
