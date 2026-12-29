import { z } from 'zod';

/** Query-string boolean: accepts only "true" or "false" and yields a real boolean. */
export const booleanString = () => z.stringbool({ truthy: ['true'], falsy: ['false'] });
