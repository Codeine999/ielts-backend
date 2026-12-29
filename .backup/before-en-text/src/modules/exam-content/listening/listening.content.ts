import { z } from 'zod';
import { BadRequestException } from '../../../common/exceptions/http.exception';
import { IeltsWebPartSchema, ImportIeltsWebReadingDtoSchema } from '../../tests/dto/tests.dto';
import { convertIeltsWebReadingToCreateDto, serializeToIeltsWebReadingFormat } from '../../tests/tests.mapper';
import { defineSkillContent, expectCount } from '../core/skill-content';

/** One line of the script: "Speaker: what they say". */
const LINE = /^([^:]{1,40}): (.+)$/s;

/**
 * Same question types as Reading. The single text of each part is the script, one spoken turn per
 * paragraph, and `audioUrl` is its recording. Without one the player has to speak the script.
 */
export const ListeningContentSchema = ImportIeltsWebReadingDtoSchema.extend({
  parts: z.array(IeltsWebPartSchema.extend({ audioUrl: z.url().optional() })).min(1),
});
export type ListeningContent = z.infer<typeof ListeningContentSchema>;

export const toScript = (transcript: string) =>
  transcript.split('\n').map((line) => {
    const [, speaker = '', text = line] = LINE.exec(line) ?? [];
    return { speaker, text };
  });

export const listeningContent = defineSkillContent<ListeningContent>({
  skill: 'listening',
  schema: ListeningContentSchema,
  toTest: (content) => {
    const errors = content.parts.flatMap((part) => [
      ...(part.texts.length === 1 ? [] : [`${part.id}: a part has exactly one script`]),
      ...part.texts.flatMap((text) =>
        text.paragraphs
          .filter((line) => !LINE.test(line.text) || line.text.includes('\n'))
          .map((line) => `${part.id}: write "Speaker: text" on one line, not "${line.text.slice(0, 60)}"`),
      ),
    ]);
    if (errors.length) throw new BadRequestException('Invalid Listening script', { errors });
    const test = convertIeltsWebReadingToCreateDto(content, 'listening');
    return {
      ...test,
      sections: test.sections.map((section, i) => {
        const { audioUrl, texts } = content.parts[i]!;
        const [script] = texts;
        return {
          ...section,
          audioUrl: audioUrl ?? null,
          // Kept out of the passages: those are sent to candidates before they answer
          passages: [],
          transcript: script!.paragraphs.map((line) => line.text).join('\n'),
          content: { scriptTitle: script!.title, ...(script!.note ? { scriptNote: script!.note } : {}) },
        };
      }),
    };
  },
  fromTest: (test, withAnswers) => {
    const paper = serializeToIeltsWebReadingFormat(test, withAnswers);
    return {
      ...paper,
      // `minutes` is rounded; a player has to keep the clock and the recording together.
      durationSeconds: test.durationSeconds,
      parts: paper.parts.map((part, i) => {
        const section = test.sections[i]!;
        const { scriptTitle, scriptNote } = section.content as { scriptTitle?: string; scriptNote?: string };
        return {
          ...part,
          ...(section.durationSeconds ? { durationSeconds: section.durationSeconds } : {}),
          ...(section.audioUrl ? { audioUrl: section.audioUrl } : {}),
          texts: withAnswers
            ? [
                {
                  title: scriptTitle ?? section.title,
                  ...(scriptNote ? { note: scriptNote } : {}),
                  paragraphs: (section.transcript ?? '').split('\n').map((text) => ({ id: '', text })),
                },
              ]
            : [],
        };
      }),
    };
  },
  review: (content) => [
    ...(content.kind === 'full'
      ? [
          ...expectCount('parts', content.parts.length, 4),
          ...content.parts.flatMap((p) =>
            expectCount(`${p.id} questions`, p.sections.flatMap((s) => s.questions).length, 10),
          ),
        ]
      : []),
    ...content.parts.filter((p) => !p.audioUrl).map((p) => `${p.id}: no recording, the browser will read the script aloud`),
  ],
});
