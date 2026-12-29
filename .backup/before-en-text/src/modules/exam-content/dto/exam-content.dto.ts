import { z } from 'zod';
import { SkillSchema } from '../../../common/schemas/ielts.schema';
import { booleanString } from '../../../common/utils/zod.util';

export const SkillParamsSchema = z.object({ skill: SkillSchema });
export const PaperParamsSchema = z.object({ skill: SkillSchema, slug: z.string().min(1) });
export const ImportQuerySchema = z.object({
  /** Also overwrite a paper that already exists. This deletes the answers people gave to it. */
  replace: booleanString().optional(),
});
/** The service checks the body against the schema of the skill in the path. */
export const ContentBodySchema = z.record(z.string(), z.unknown());

export const PartParamsSchema = z.object({ slug: z.string().min(1), partId: z.string().regex(/^[\w-]+$/) });
export const AudioUploadDtoSchema = z.object({ contentType: z.string().min(3) });
export const AttachAudioDtoSchema = z.object({
  objectKey: z.string().min(1).max(500),
  /** Length of the file. It becomes the time allowed for the part. */
  durationSeconds: z.int().min(1).max(3600),
});
export type AttachAudioDto = z.infer<typeof AttachAudioDtoSchema>;
