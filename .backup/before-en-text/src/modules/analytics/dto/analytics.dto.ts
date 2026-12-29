import { z } from 'zod';
import { SkillSchema } from '../../../common/schemas/ielts.schema';

export const SkillFilterSchema = z.object({ skill: SkillSchema.optional() });
