import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { createSkillAttemptRoutes } from '../shared/ielts-attempts.controller';
import { createSkillPaperRoute } from '../shared/paper.controller';
import { WritingOneShotSchema, WritingSaveSchema, WritingSubmitSchema } from '../shared/ielts-attempts.dto';
import type { WritingService } from './writing.service';

/** /api/ielts/writing/attempts. Chain routes that only Writing needs here. */
export function createWritingController(service: WritingService, guards: AuthGuardMacroApp) {
  // A second instance, so that the /api/ielts/writing prefix does not apply to the admin route.
  return new Elysia({ name: 'writing-controller' })
    .use(
      createSkillAttemptRoutes(service, guards, {
        save: WritingSaveSchema,
        submit: WritingSubmitSchema,
        oneShot: WritingOneShotSchema,
      }),
    )
    .use(createSkillPaperRoute(service, guards));
}
