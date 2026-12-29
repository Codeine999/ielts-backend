import { Elysia } from 'elysia';
import { langOf } from '../../i18n/localize';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import { RateLimitPresets } from '../../common/guards/rate-limit.guard';
import {
  GradeSpeakingDtoSchema,
  GradeWritingDtoSchema,
  PresignSpeakingAudioDtoSchema,
  TranscribeSpeakingDtoSchema,
} from './dto/ai-grading.dto';
import type { AiGradingService } from './ai-grading.service';

export function createAiGradingController(
  service: AiGradingService,
  guards: AuthGuardMacroApp,
) {
  return new Elysia({ name: 'ai-grading-controller', prefix: '/api/ai-grading' })
    .use(guards.authGuard)
    .use(guards.rateLimitGuard)
    .get('/status', () => ({ success: true, data: service.getStatus() }), {
      detail: { tags: ['AI Grading'], summary: 'Which graders and speech services are connected' },
    })
    .post(
      '/speaking/transcribe',
      async ({ actor, body }) => ({ success: true, data: await service.transcribeSpeaking(actor, body) }),
      {
        actor: true,
        body: TranscribeSpeakingDtoSchema,
        rateLimit: RateLimitPresets.AI_GRADING,
        detail: { tags: ['AI Grading'], summary: 'Transcribe a Speaking recording (501 until a provider is connected)' },
      },
    )
    .post(
      '/writing',
      async ({ actor, body, request, server }) => {
        // Bun closes a silent connection after 30 seconds, and a model can think for longer
        server?.timeout(request, 240);
        const result = await service.gradeWriting(actor, body, langOf(request.headers));
        return { success: true, data: result };
      },
      {
        actor: true,
        body: GradeWritingDtoSchema,
        rateLimit: RateLimitPresets.AI_GRADING,
        detail: {
          tags: ['AI Grading'],
          summary: 'Grade a Writing Task 1 or Task 2 essay against IELTS 4-criteria rubric & answer key',
        },
      },
    )
    .post(
      '/speaking/presign',
      async ({ actor, body }) => {
        const result = await service.presignSpeakingUpload(actor, body);
        return { success: true, data: result };
      },
      {
        actor: true,
        body: PresignSpeakingAudioDtoSchema,
        detail: {
          tags: ['AI Grading'],
          summary: 'Generate presigned PUT URL for Speaking audio recording upload',
        },
      },
    )
    .post(
      '/speaking/grade',
      async ({ actor, body }) => {
        const result = await service.gradeSpeaking(actor, body);
        return { success: true, data: result };
      },
      {
        actor: true,
        body: GradeSpeakingDtoSchema,
        rateLimit: RateLimitPresets.AI_GRADING,
        detail: {
          tags: ['AI Grading'],
          summary: 'Grade a Speaking submission against IELTS 4-criteria Speaking rubric',
        },
      },
    );
}
