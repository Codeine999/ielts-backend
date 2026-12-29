import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { createSkillAttemptRoutes } from '../shared/ielts-attempts.controller';
import { createSkillPaperRoute } from '../shared/paper.controller';
import { ObjectiveOneShotSchema, ObjectiveSaveSchema, ObjectiveSubmitSchema } from '../shared/ielts-attempts.dto';
import type { ListeningService } from './listening.service';

/** /api/ielts/listening/attempts. Chain routes that only Listening needs here. */
export function createListeningController(service: ListeningService, guards: AuthGuardMacroApp) {
  // A second instance, so that the /api/ielts/listening prefix does not apply to the admin route.
  return new Elysia({ name: 'listening-controller' })
    .use(
      createSkillAttemptRoutes(service, guards, {
        save: ObjectiveSaveSchema,
        submit: ObjectiveSubmitSchema,
        oneShot: ObjectiveOneShotSchema,
      }),
    )
    .use(createSkillPaperRoute(service, guards));
}
