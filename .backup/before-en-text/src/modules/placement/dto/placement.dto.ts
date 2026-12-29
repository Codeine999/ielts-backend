import { z } from 'zod';
import { CefrLevelSchema } from '../../../common/schemas/ielts.schema';
import { PLACEMENT_ITEMS, SELF_RATED_SKILLS } from '../placement-content';

const ItemIdSchema = z.enum(PLACEMENT_ITEMS.map((item) => item.id) as [string, ...string[]]);

export const SubmitPlacementDtoSchema = z.object({
  /** Version returned with the paper, so answers are never scored against changed items. */
  version: z.int().min(1),
  /** Item id to option index. Leave out items the learner did not know. */
  answers: z.partialRecord(ItemIdSchema, z.int().min(0).max(3)),
  selfAssessment: z.partialRecord(z.enum(SELF_RATED_SKILLS), CefrLevelSchema).default({}),
  timeSpentSeconds: z.int().min(0).max(86_400).default(0),
});
export type SubmitPlacementDto = z.infer<typeof SubmitPlacementDtoSchema>;
