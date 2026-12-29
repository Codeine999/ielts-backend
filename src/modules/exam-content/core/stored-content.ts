import type { z } from 'zod';
import { ConflictException } from '../../../common/exceptions/http.exception';

/** Reads section JSON written by toTest. Papers saved before these schemas existed have another shape. */
export function readStored<T>(schema: z.ZodType<T>, value: unknown, slug: string): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ConflictException(
    `"${slug}" was saved in an older format. Import it again as a content file.`,
    undefined,
    'OLD_CONTENT_FORMAT',
  );
}
