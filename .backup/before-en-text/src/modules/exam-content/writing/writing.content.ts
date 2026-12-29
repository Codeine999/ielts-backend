import { z } from 'zod';
import { inferIeltsModuleFromLabel, toSlug } from '../../tests/tests.mapper';
import { defineSkillContent, expectCount } from '../core/skill-content';
import { readStored } from '../core/stored-content';

const SeriesChart = {
  title: z.string().min(1),
  unit: z.string(),
  max: z.number().positive(),
  series: z.array(z.string().min(1)).min(1),
  groups: z.array(z.object({ label: z.string().min(1), values: z.array(z.number()) })).min(1),
};

/** Task 1 visuals. The web app draws `bar` today. Add the drawing there before using another kind. */
export const WritingVisualSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('bar'), ...SeriesChart }),
    z.object({ kind: z.literal('line'), ...SeriesChart }),
    z.object({
      kind: z.literal('table'),
      title: z.string().min(1),
      columns: z.array(z.string()).min(2),
      rows: z.array(z.array(z.string())).min(1),
    }),
    /** Maps, processes and pie charts, as a picture with a full text description. */
    z.object({ kind: z.literal('image'), title: z.string().min(1), url: z.string().min(1), description: z.string().min(1) }),
  ])
  .refine(
    (visual) =>
      visual.kind === 'image' ||
      (visual.kind === 'table'
        ? visual.rows.every((row) => row.length === visual.columns.length)
        : visual.groups.every((group) => group.values.length === visual.series.length)),
    'Every row needs one value per column or series',
  );

/** What the candidate sees. */
const PublicTaskSchema = z.object({
  title: z.string().min(1),
  minutes: z.int().min(1),
  minWords: z.int().min(1),
  prompt: z.array(z.string().min(1)).min(1),
  bullets: z.array(z.string().min(1)).optional(),
  instruction: z.string().min(1),
  chart: WritingVisualSchema.optional(),
});

/** What the grader uses, and the candidate sees after submitting. */
const TaskAnswerSchema = z.object({
  sampleAnswer: z.string().min(1).optional(),
  keyPoints: z.array(z.string().min(1)).optional(),
});

const WritingTaskSchema = PublicTaskSchema.extend(TaskAnswerSchema.shape);

export const WritingContentSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  module: z.enum(['Academic', 'General Training']),
  topics: z.tuple([z.string().min(1), z.string().min(1)]),
  tasks: z.tuple([WritingTaskSchema, WritingTaskSchema]),
});
export type WritingContent = z.infer<typeof WritingContentSchema>;

export const writingContent = defineSkillContent<WritingContent>({
  skill: 'writing',
  schema: WritingContentSchema,
  toTest: (content) => ({
    slug: toSlug(content.id),
    title: content.title,
    skill: 'writing',
    module: inferIeltsModuleFromLabel(content.module),
    moduleLabel: content.module,
    format: 'full_test',
    isPublished: true,
    durationSeconds: content.tasks.reduce((sum, task) => sum + task.minutes * 60, 0),
    sections: content.tasks.map(({ sampleAnswer, keyPoints, ...task }, i) => ({
      sectionNumber: i + 1,
      partKey: `T${i + 1}`,
      title: task.title,
      subtitle: content.topics[i],
      durationSeconds: task.minutes * 60,
      content: task,
      answerKey: { minWords: task.minWords, taskType: `Task ${i + 1}`, sampleAnswer, keyPoints },
    })),
  }),
  fromTest: (test, withAnswers) => ({
    id: test.slug,
    title: test.title,
    module: test.moduleLabel,
    topics: test.sections.map((section) => section.subtitle ?? ''),
    tasks: test.sections.map((section) => ({
      ...readStored(PublicTaskSchema, section.content, test.slug),
      ...(withAnswers ? readStored(TaskAnswerSchema, section.answerKey, test.slug) : {}),
    })),
  }),
  review: (content) => [
    ...expectCount('Task 1 minimum words', content.tasks[0].minWords, 150),
    ...expectCount('Task 2 minimum words', content.tasks[1].minWords, 250),
    ...expectCount('minutes', content.tasks[0].minutes + content.tasks[1].minutes, 60),
    ...(content.module === 'Academic' && !content.tasks[0].chart ? ['Task 1: Academic needs a visual'] : []),
    ...(content.module === 'General Training' && content.tasks[0].bullets?.length !== 3
      ? ['Task 1: a letter has three bullet points']
      : []),
    ...content.tasks.filter((task) => !task.sampleAnswer).map((task) => `${task.title}: no model answer`),
  ],
});
