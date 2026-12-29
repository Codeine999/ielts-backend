import { z } from 'zod';
import { toSlug } from '../../tests/tests.mapper';
import { defineSkillContent, expectRange } from '../core/skill-content';
import { readStored } from '../core/stored-content';

const TopicSchema = z.object({ topic: z.string().min(1), questions: z.array(z.string().min(1)).min(1) });
const Part1Schema = z.array(TopicSchema).min(1);
const Part2Schema = z.object({
  prompt: z.string().min(1),
  points: z.array(z.string().min(1)).min(1),
  closing: z.string().min(1),
});

export const SpeakingContentSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  topics: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  part1: Part1Schema,
  part2: Part2Schema,
  part3: TopicSchema,
});
export type SpeakingContent = z.infer<typeof SpeakingContentSchema>;

/** What the examiner says around the Part 2 cue card. The web app shows the same lines. */
export const PART2_LINES = {
  prepare:
    "Now I'm going to give you a topic, and I'd like you to talk about it for one to two minutes. Before you talk, you have one minute to think about what you're going to say.",
  talk: 'All right? Please start speaking now.',
};

/** The answers a part asks for, in order. A recording names one by its position here. */
export function speakingQuestions(sectionNumber: number, content: unknown, slug: string): string[] {
  const read = <T>(schema: z.ZodType<T>) => readStored(z.object({ questions: schema }), content, slug).questions;
  if (sectionNumber === 1) return read(Part1Schema).flatMap((topic) => topic.questions);
  if (sectionNumber === 2) return [read(Part2Schema).prompt];
  return read(TopicSchema).questions;
}

/** What has to be read aloud for a part. The keys are those of `content.audio`. */
export function speakingClips(sectionNumber: number, content: unknown, slug: string) {
  if (sectionNumber === 2)
    return [
      { key: 'prepare', text: PART2_LINES.prepare },
      { key: '0', text: PART2_LINES.talk },
    ];
  return speakingQuestions(sectionNumber, content, slug).map((text, i) => ({ key: String(i), text }));
}

const AudioSchema = z.object({ audio: z.record(z.string(), z.url()).default({}) });

/** Links to the recorded questions of a part, by clip key. */
export const speakingAudio = (content: unknown) => AudioSchema.safeParse(content).data?.audio ?? {};

/** Upper end of the official times: 4-5, 3-4 and 4-5 minutes. */
const PART_SECONDS = [300, 240, 300] as const;

export const speakingContent = defineSkillContent<SpeakingContent>({
  skill: 'speaking',
  schema: SpeakingContentSchema,
  toTest: ({ id, title, topics, part1, part2, part3 }) => ({
    slug: toSlug(id),
    title,
    skill: 'speaking',
    module: 'both',
    moduleLabel: 'Academic / General Training',
    format: 'full_test',
    isPublished: true,
    durationSeconds: PART_SECONDS.reduce((a, b) => a + b, 0),
    sections: [part1, part2, part3].map((questions, i) => ({
      sectionNumber: i + 1,
      partKey: `P${i + 1}`,
      title: `Part ${i + 1}`,
      subtitle: topics[i],
      durationSeconds: PART_SECONDS[i],
      content: { questions },
    })),
  }),
  // The examiner asks these aloud, so there is nothing to hide before the test
  fromTest: (test) => {
    const part = <T>(i: number, schema: z.ZodType<T>) =>
      readStored(z.object({ questions: schema }), test.sections[i]?.content, test.slug).questions;
    const [audio1, audio2, audio3] = [0, 1, 2].map((i) => speakingAudio(test.sections[i]?.content));
    const audio = { part1: audio1!, part2: audio2!, part3: audio3! };
    return {
      id: test.slug,
      title: test.title,
      topics: test.sections.map((section) => section.subtitle ?? ''),
      part1: part(0, Part1Schema),
      part2: part(1, Part2Schema),
      part3: part(2, TopicSchema),
      // Not part of a content file: reading it back in drops this
      ...(Object.values(audio).some((part) => Object.keys(part).length) ? { audio } : {}),
    };
  },
  review: ({ part1, part2, part3 }) => [
    ...expectRange('Part 1 topics', part1.length, 2, 3),
    ...expectRange('Part 2 points', part2.points.length, 3, 4),
    ...expectRange('Part 3 questions', part3.questions.length, 4, 6),
  ],
});
