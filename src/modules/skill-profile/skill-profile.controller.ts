import { Elysia } from 'elysia';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import type { SkillProfileService } from './skill-profile.service';

export function createSkillProfileController(service: SkillProfileService, guards: AuthGuardMacroApp) {
  return new Elysia({ name: 'skill-profile-controller', prefix: '/api/skill-profile' })
    .use(guards.authGuard)
    .get('/', async ({ actor }) => ({ success: true, data: await service.getProfile(actor) }), {
      actor: true,
      detail: {
        tags: ['Skill Profile'],
        summary: 'Six skill axes for the hexagon, the weakest of them, and question types by accuracy',
      },
    });
}
