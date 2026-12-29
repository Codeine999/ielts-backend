import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import type { AiGateway } from '../../lib/ai/ai-providers';
import { AiGradingService } from './ai-grading.service';
import { createAiGradingController } from './ai-grading.controller';

export function createAiGradingModule(prisma: PrismaService, guards: AuthGuardMacroApp, ai: AiGateway) {
  const service = new AiGradingService(prisma, ai);
  return createAiGradingController(service, guards);
}
