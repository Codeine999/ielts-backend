import { Elysia } from 'elysia';
import { z } from 'zod';
import { booleanString } from '../../common/utils/zod.util';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import {
  AdminListTestsQuerySchema,
  CreateTestDtoSchema,
  ImportIeltsWebReadingDtoSchema,
  ListTestsQuerySchema,
  PatchTestMetadataDtoSchema,
  UpdateTestDtoSchema,
} from './dto/tests.dto';
import type { TestsService } from './tests.service';

export function createTestsController(testsService: TestsService, guards: AuthGuardMacroApp) {
  const publicTestsRouter = new Elysia({ name: 'tests-controller', prefix: '/api/tests' })
    .use(guards.authGuard)
    .get(
      '/',
      async ({ query, authUser }) => {
        const result = await testsService.listPublishedTests(query, authUser?.id);
        return { success: true, data: result };
      },
      {
        query: ListTestsQuerySchema,
        detail: {
          tags: ['Tests'],
          summary:
            'List published IELTS tests (Reading, Writing, Listening, Speaking • Academic & General Training)',
        },
      },
    )
    .get(
      '/index.json',
      async ({ query }) => {
        return testsService.getIeltsWebReadingIndex(query.skill);
      },
      {
        query: z.object({ skill: z.enum(['reading', 'listening']).optional() }),
        detail: {
          tags: ['Tests'],
          summary: 'Direct ielts-web compatible TestSummary[] index endpoint',
        },
      },
    )
    .get(
      '/reading-index',
      async () => {
        const items = await testsService.getIeltsWebReadingIndex();
        return { success: true, data: items };
      },
      {
        detail: {
          tags: ['Tests'],
          summary: 'Get Reading tests summary list structured for ielts-web frontend',
        },
      },
    )
    .get(
      '/bookmarks',
      async ({ user }) => {
        const items = await testsService.listBookmarks(user.id);
        return { success: true, data: items };
      },
      {
        auth: true,
        detail: {
          tags: ['Tests'],
          summary: 'List bookmarked tests for the authenticated user',
        },
      },
    )
    .get(
      '/:idOrSlug',
      async ({ params, query, authUser }) => {
        const isJsonFileRequest = params.idOrSlug.endsWith('.json');
        if (isJsonFileRequest || query.format === 'ielts-web') {
          const isAdmin = authUser?.role === 'admin';
          const payload = await testsService.getReadingFormatByIdOrSlug(
            params.idOrSlug,
            query.includeAnswers === true,
            isAdmin,
          );
          return isJsonFileRequest ? payload : { success: true, data: payload };
        }

        const test = await testsService.getPublicTestByIdOrSlug(params.idOrSlug);
        return { success: true, data: test };
      },
      {
        params: z.object({ idOrSlug: z.string() }),
        query: z.object({
          format: z.string().optional(),
          includeAnswers: booleanString().optional(),
        }),
        detail: {
          tags: ['Tests'],
          summary: 'Get exam paper by UUID or slug (answer keys hidden until submitted)',
        },
      },
    )
    .get(
      '/:idOrSlug/reading-format',
      async ({ params, query, authUser }) => {
        const isAdmin = authUser?.role === 'admin';
        const payload = await testsService.getReadingFormatByIdOrSlug(
          params.idOrSlug,
          query.includeAnswers === true,
          isAdmin,
        );
        return { success: true, data: payload };
      },
      {
        params: z.object({ idOrSlug: z.string() }),
        query: z.object({
          includeAnswers: booleanString().optional(),
        }),
        detail: {
          tags: ['Tests'],
          summary: 'Get Reading test serialized in exact ielts-web ReadingTest format',
        },
      },
    )
    .post(
      '/:idOrSlug/bookmark',
      async ({ params, user }) => {
        const result = await testsService.bookmarkTest(user.id, params.idOrSlug);
        return { success: true, data: result };
      },
      {
        auth: true,
        params: z.object({ idOrSlug: z.string() }),
        detail: {
          tags: ['Tests'],
          summary: 'Bookmark a test',
        },
      },
    )
    .delete(
      '/:idOrSlug/bookmark',
      async ({ params, user }) => {
        const result = await testsService.unbookmarkTest(user.id, params.idOrSlug);
        return { success: true, data: result };
      },
      {
        auth: true,
        params: z.object({ idOrSlug: z.string() }),
        detail: {
          tags: ['Tests'],
          summary: 'Remove a test bookmark',
        },
      },
    );

  const adminTestsRouter = new Elysia({ name: 'admin-tests-controller', prefix: '/api/admin/tests' })
    .use(guards.authGuard)
    .get(
      '/',
      async ({ query }) => {
        const result = await testsService.adminListTests(query);
        return { success: true, data: result };
      },
      {
        roles: ['admin'],
        query: AdminListTestsQuerySchema,
        detail: {
          tags: ['Tests'],
          summary: '[Admin] List all tests (published & drafts) with filtering and pagination',
        },
      },
    )
    .get(
      '/:idOrSlug',
      async ({ params }) => {
        const result = await testsService.adminGetTest(params.idOrSlug);
        return { success: true, data: result };
      },
      {
        roles: ['admin'],
        params: z.object({ idOrSlug: z.string() }),
        detail: {
          tags: ['Tests'],
          summary: '[Admin] Get full test graph including answer keys, teach evidence, and model essays',
        },
      },
    )
    .post(
      '/',
      async ({ body, set }) => {
        const created = await testsService.adminCreateTest(body);
        set.status = 201;
        return { success: true, data: created };
      },
      {
        roles: ['admin'],
        body: CreateTestDtoSchema,
        detail: {
          tags: ['Tests'],
          summary: '[Admin] Create a new IELTS test (Reading, Writing, Listening, Speaking) with answer keys',
        },
      },
    )
    .post(
      '/import-reading',
      async ({ body, set }) => {
        const result = await testsService.adminImportIeltsWebReading(body);
        set.status = result.action === 'created' ? 201 : 200;
        return { success: true, data: result };
      },
      {
        roles: ['admin'],
        body: ImportIeltsWebReadingDtoSchema,
        detail: {
          tags: ['Tests'],
          deprecated: true,
          summary: '[Admin] Use POST /api/admin/exam-content/reading instead',
        },
      },
    )
    .put(
      '/:idOrSlug',
      async ({ params, body }) => {
        const updated = await testsService.adminReplaceTest(params.idOrSlug, body);
        return { success: true, data: updated };
      },
      {
        roles: ['admin'],
        params: z.object({ idOrSlug: z.string() }),
        body: UpdateTestDtoSchema,
        detail: {
          tags: ['Tests'],
          summary: '[Admin] Replace full test graph (sections, passages, question groups, questions & answer keys)',
        },
      },
    )
    .patch(
      '/:idOrSlug',
      async ({ params, body }) => {
        const updated = await testsService.adminPatchTest(params.idOrSlug, body);
        return { success: true, data: updated };
      },
      {
        roles: ['admin'],
        params: z.object({ idOrSlug: z.string() }),
        body: PatchTestMetadataDtoSchema,
        detail: {
          tags: ['Tests'],
          summary: '[Admin] Partially update test metadata (e.g. publish/unpublish, difficulty, premium)',
        },
      },
    )
    .delete(
      '/:idOrSlug',
      async ({ params }) => {
        const deleted = await testsService.adminDeleteTest(params.idOrSlug);
        return { success: true, data: deleted };
      },
      {
        roles: ['admin'],
        params: z.object({ idOrSlug: z.string() }),
        detail: {
          tags: ['Tests'],
          summary: '[Admin] Delete a test and cascade its sections & questions',
        },
      },
    );

  return new Elysia({ name: 'tests-module' }).use(publicTestsRouter).use(adminTestsRouter);
}
