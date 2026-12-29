import { z } from 'zod';
import { SkillSchema } from '../../../common/schemas/ielts.schema';

const MistakeStatusSchema = z.enum(['unreviewed', 'practicing', 'mastered']);

export const ListMistakesQuerySchema = z.object({
  skill: SkillSchema.optional(),
  status: MistakeStatusSchema.optional(),
  questionType: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListMistakesQuery = z.infer<typeof ListMistakesQuerySchema>;

export const UpdateMistakeDtoSchema = z.object({
  status: MistakeStatusSchema.optional(),
  userNote: z.string().max(1000).nullable().optional(),
});
export type UpdateMistakeDto = z.infer<typeof UpdateMistakeDtoSchema>;
