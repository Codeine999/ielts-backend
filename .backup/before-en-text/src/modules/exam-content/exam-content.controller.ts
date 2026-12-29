import { Elysia } from 'elysia';
import { z } from 'zod';
import { ConflictException } from '../../common/exceptions/http.exception';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import {
  AttachAudioDtoSchema,
  AudioUploadDtoSchema,
  ContentBodySchema,
  ImportQuerySchema,
  PaperParamsSchema,
  PartParamsSchema,
  SkillParamsSchema,
} from './dto/exam-content.dto';
import type { ExamContentService } from './exam-content.service';

export function createExamContentController(service: ExamContentService, guards: AuthGuardMacroApp) {
  const papers = new Elysia({ name: 'exam-content-controller', prefix: '/api/exam-content' })
    .get('/:skill/schema', ({ params }) => ({ success: true, data: service.getSchema(params.skill) }), {
      params: SkillParamsSchema,
      detail: { tags: ['Exam Content'], summary: 'JSON Schema of a content file for this skill' },
    })
    .get(
      '/:skill/papers/:slug',
      async ({ params }) => ({ success: true, data: await service.getPaper(params.skill, params.slug) }),
      {
        params: PaperParamsSchema,
        detail: { tags: ['Exam Content'], summary: 'A published paper as the candidate sees it, without answers or scripts' },
      },
    );

  const admin = new Elysia({ name: 'admin-exam-content-controller', prefix: '/api/admin/exam-content' })
    .use(guards.authGuard)
    .post(
      '/:skill/validate',
      ({ params, body }) => {
        const { test, warnings } = service.validate(params.skill, body);
        return { success: true, data: { slug: test.slug, warnings } };
      },
      {
        roles: ['admin'],
        params: SkillParamsSchema,
        body: ContentBodySchema,
        detail: { tags: ['Exam Content'], summary: '[Admin] Check a content file without saving it' },
      },
    )
    .post(
      '/:skill',
      async ({ params, query, body, set }) => {
        const result = await service.import(params.skill, body, query.replace);
        if (result.action === 'different')
          throw new ConflictException(`"${result.slug}" already exists with other content`, result, 'PAPER_EXISTS');
        if (result.action === 'created') set.status = 201;
        return { success: true, data: result };
      },
      {
        roles: ['admin'],
        params: SkillParamsSchema,
        query: ImportQuerySchema,
        body: ContentBodySchema,
        detail: {
          tags: ['Exam Content'],
          summary: '[Admin] Save a content file. A changed paper needs ?replace=true, which deletes answers given to it',
        },
      },
    )
    .post(
      '/listening/papers/:slug/parts/:partId/audio-upload-url',
      async ({ params, body }) => ({
        success: true,
        data: await service.createAudioUploadUrl(params.slug, params.partId, body.contentType),
      }),
      {
        roles: ['admin'],
        params: PartParamsSchema,
        body: AudioUploadDtoSchema,
        detail: { tags: ['Exam Content'], summary: '[Admin] Get a URL to PUT the recording of a part to the bucket' },
      },
    )
    .put(
      '/listening/papers/:slug/parts/:partId/audio',
      async ({ params, body }) => ({ success: true, data: await service.attachAudio(params.slug, params.partId, body) }),
      {
        roles: ['admin'],
        params: PartParamsSchema,
        body: AttachAudioDtoSchema,
        detail: {
          tags: ['Exam Content'],
          summary: '[Admin] Attach an uploaded recording to a part. Its length becomes the time allowed',
        },
      },
    )
    .post(
      '/listening/papers/:slug/audio',
      async ({ params }) => ({ success: true, data: await service.createAudio(params.slug) }),
      {
        roles: ['admin'],
        params: z.object({ slug: z.string().min(1) }),
        detail: {
          tags: ['Exam Content'],
          summary: '[Admin] Record the missing audio of a Listening paper (501 until a provider is connected)',
        },
      },
    );

  return new Elysia({ name: 'exam-content-module' }).use(papers).use(admin);
}
