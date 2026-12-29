import { Elysia } from 'elysia';
import { z } from 'zod';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { SkillSchema } from '../../../../common/schemas/ielts.schema';
import { ImportQuerySchema } from '../../../exam-content/dto/exam-content.dto';
import type { IeltsAdminService } from './ielts-admin.service';

/** `skill` picks the format; the other fields are the paper, checked by that skill's schema. */
const AddPaperDtoSchema = z.looseObject({ skill: SkillSchema });

export function createIeltsAdminController(service: IeltsAdminService, guards: AuthGuardMacroApp) {
  return new Elysia({ name: 'ielts-admin-controller', prefix: '/api/admin/ielts' })
    .use(guards.authGuard)
    .post(
      '/add',
      async ({ body, query, set }) => {
        const { skill, ...paper } = body;
        const result = await service.addPaper(skill, paper, query.replace);
        if (result.action === 'created') set.status = 201;
        return { success: true, data: result };
      },
      {
        roles: ['admin'],
        body: AddPaperDtoSchema,
        query: ImportQuerySchema,
        detail: {
          tags: ['IELTS Admin'],
          summary: '[Admin] Add a paper. A changed paper needs ?replace=true, which deletes answers given to it',
        },
      },
    );
}
