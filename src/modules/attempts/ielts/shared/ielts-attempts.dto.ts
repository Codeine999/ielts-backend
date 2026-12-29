import { z } from 'zod';
import {
  ListAttemptsQuerySchema,
  SaveAttemptProgressDtoSchema,
  StartAttemptDtoSchema,
  SubmitAttemptDtoSchema,
} from './attempts.dto';

export { StartAttemptDtoSchema } from './attempts.dto';

export const AttemptIdParamsSchema = z.object({ id: z.uuid() });
export const ListSkillAttemptsQuerySchema = ListAttemptsQuerySchema.omit({ skill: true });

// Only for the one-shot submit of /api/tests, which creates the attempt as well
const submit = SubmitAttemptDtoSchema.unwrap().omit({
  id: true,
  sectionId: true,
  partIndex: true,
  selectedParts: true,
  isTimed: true,
});

/** Reading and Listening: answers to numbered questions. */
export const ObjectiveSaveSchema = SaveAttemptProgressDtoSchema.omit({ essays: true });
export const ObjectiveSubmitSchema = submit.omit({ essays: true }).optional();

const notObjective = { answers: true, answersMap: true, flags: true, crossedMap: true } as const;

/** Writing: essays. */
export const WritingSaveSchema = SaveAttemptProgressDtoSchema.omit(notObjective);
export const WritingSubmitSchema = submit.omit(notObjective).optional();

/** Speaking: the recordings go through /api/ai-grading, so only the clock is saved here. */
export const SpeakingSaveSchema = WritingSaveSchema.omit({ essays: true });
export const SpeakingSubmitSchema = submit.omit({ ...notObjective, essays: true }).optional();

/** Start and hand in with one request: what starting takes, plus what the skill submits. */
const oneShot = <T extends z.ZodRawShape>(body: z.ZodObject<T>) => StartAttemptDtoSchema.extend(body.shape);
export const ObjectiveOneShotSchema = oneShot(ObjectiveSubmitSchema.unwrap());
export const WritingOneShotSchema = oneShot(WritingSubmitSchema.unwrap());
export const SpeakingOneShotSchema = oneShot(SpeakingSubmitSchema.unwrap());
