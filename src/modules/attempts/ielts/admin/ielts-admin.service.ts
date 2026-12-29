import type { IeltsSkill } from '../../../../generated/prisma/client';
import type { IeltsAttemptsService } from '../shared/ielts-attempts.service';

/** /api/admin/ielts/add takes any skill; each skill's own service does the work. */
export class IeltsAdminService {
  constructor(private readonly skills: Record<IeltsSkill, IeltsAttemptsService>) {}

  addPaper(skill: IeltsSkill, paper: unknown, replace = false) {
    return this.skills[skill].createPaper(paper, replace);
  }
}
