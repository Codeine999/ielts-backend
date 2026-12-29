import { Elysia } from 'elysia';
import { z } from 'zod';
import type { AuthGuardMacroApp } from '../../../../common/guards/auth.guard';
import { ImportQuerySchema } from '../../../exam-content/dto/exam-content.dto';
import type { IeltsAttemptsService } from './ielts-attempts.service';

/** The service checks the body against its skill's format. */
export const PaperBodySchema = z.looseObject({});

/** POST /api/admin/ielts/<skill>: add one paper of that skill. */
export function createSkillPaperRoute(service: IeltsAttemptsService, guards: AuthGuardMacroApp) {
  const path: string = `/api/admin/ielts/${service.skill}`;
  return new Elysia({ name: `ielts-${service.skill}-papers` })
    .use(guards.authGuard)
    .post(
      path,
      async ({ body, query, set }) => {
        const result = await service.createPaper(body, query.replace);
        if (result.action === 'created') set.status = 201;
        return { success: true, data: result };
      },
      {
        roles: ['admin'],
        body: PaperBodySchema,
        query: ImportQuerySchema,
        detail: {
          tags: ['IELTS Admin'],
          summary: `[Admin] Add a ${service.skill} paper. A changed paper needs ?replace=true, which deletes answers given to it`,
        },
      },
    );
}
