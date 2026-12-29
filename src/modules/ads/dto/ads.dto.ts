import { z } from 'zod';

/** http(s) only, so a link can never run script in the reader's page. */
const webUrl = z.url({ protocol: /^https?$/ }).max(2000);

const fields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).nullable(),
  imageUrl: webUrl.nullable(),
  targetUrl: webUrl,
  isActive: z.boolean(),
  startsAt: z.coerce.date().nullable(),
  endsAt: z.coerce.date().nullable(),
};

export const CreateAdDtoSchema = z.object({
  ...fields,
  description: fields.description.optional(),
  imageUrl: fields.imageUrl.optional(),
  isActive: fields.isActive.optional(),
  startsAt: fields.startsAt.optional(),
  endsAt: fields.endsAt.optional(),
});

export const UpdateAdDtoSchema = z.object(fields).partial();

export const AdIdParamsSchema = z.object({ id: z.uuid() });

export type CreateAdDto = z.infer<typeof CreateAdDtoSchema>;
export type UpdateAdDto = z.infer<typeof UpdateAdDtoSchema>;
