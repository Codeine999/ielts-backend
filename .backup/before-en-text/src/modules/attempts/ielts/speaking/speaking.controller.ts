import { Elysia } from 'elysia';
import { RateLimitPresets } from '../../../../common/guards/rate-limit.guard';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { createSkillAttemptRoutes } from '../shared/ielts-attempts.controller';
import { createSkillPaperRoute } from '../shared/paper.controller';
import { AttemptIdParamsSchema, SpeakingOneShotSchema, SpeakingSaveSchema, SpeakingSubmitSchema } from '../shared/ielts-attempts.dto';
import type { SpeakingService } from './speaking.service';
import { SpeakingRecordingSchema } from './speaking.dto';

/** /api/ielts/speaking/attempts. Chain routes that only Speaking needs here. */
export function createSpeakingController(service: SpeakingService, guards: AuthGuardMacroApp) {
  const tags = ['IELTS Speaking'];
  const recordings = new Elysia({ name: 'speaking-recordings', prefix: '/api/ielts/speaking' })
    .use(guards.authGuard)
    .use(guards.rateLimitGuard)
    .get('/recordings', () => ({ success: true, data: service.recordingStatus() }), {
      detail: { tags, summary: 'Whether recordings can be saved on this server' },
    })
    .post(
      '/attempts/:id/recordings',
      async ({ actor, params, body }) => ({
        success: true,
        data: await service.saveRecording(actor, params.id, body),
      }),
      {
        actor: true,
        rateLimit: RateLimitPresets.RECORDING_UPLOAD,
        params: AttemptIdParamsSchema,
        body: SpeakingRecordingSchema,
        detail: { tags, summary: 'Upload the recorded answer to one question' },
      },
    )
    .get(
      '/attempts/:id/recordings',
      async ({ actor, params }) => ({ success: true, data: await service.listRecordings(actor, params.id) }),
      { actor: true, params: AttemptIdParamsSchema, detail: { tags, summary: 'Play back an attempt' } },
    );
  // A second instance, so that the /api/ielts/speaking prefix does not apply to the admin route.
  return new Elysia({ name: 'speaking-controller' })
    .use(
      createSkillAttemptRoutes(service, guards, {
        save: SpeakingSaveSchema,
        submit: SpeakingSubmitSchema,
        oneShot: SpeakingOneShotSchema,
      }),
    )
    .use(createSkillPaperRoute(service, guards))
    .use(recordings);
}
