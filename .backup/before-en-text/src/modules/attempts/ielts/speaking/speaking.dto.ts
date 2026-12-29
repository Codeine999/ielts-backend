import { z } from 'zod';

/** A two-minute answer in Opus is about 1 MB. */
const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

/** multipart/form-data, so numbers arrive as text. */
export const SpeakingRecordingSchema = z.object({
  sectionId: z.uuid(),
  questionIndex: z.coerce.number().int().min(0).max(100),
  durationSeconds: z.coerce.number().int().min(1).max(600),
  file: z
    .instanceof(File)
    .refine((file) => file.size > 0 && file.size <= MAX_RECORDING_BYTES, 'The recording is empty or over 10 MB'),
});
export type SpeakingRecordingDto = z.infer<typeof SpeakingRecordingSchema>;
