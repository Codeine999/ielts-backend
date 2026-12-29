import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { createSkillAttemptRoutes } from '../shared/ielts-attempts.controller';
import { createSkillPaperRoute } from '../shared/paper.controller';
import { ObjectiveOneShotSchema, ObjectiveSaveSchema, ObjectiveSubmitSchema } from '../shared/ielts-attempts.dto';
import type { ReadingService } from './reading.service';

/** /api/ielts/reading/attempts. Chain routes that only Reading needs here. */
export function createReadingController(service: ReadingService, guards: AuthGuardMacroApp) {
  // A second instance, so that the /api/ielts/reading prefix does not apply to the admin route.
  return new Elysia({ name: 'reading-controller' })
    .use(
      createSkillAttemptRoutes(service, guards, {
        save: ObjectiveSaveSchema,
        submit: ObjectiveSubmitSchema,
        oneShot: ObjectiveOneShotSchema,
      }),
    )
    .use(createSkillPaperRoute(service, guards));
}
