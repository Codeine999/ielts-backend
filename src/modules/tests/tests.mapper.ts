import { Prisma, type IeltsModule, type QuestionGroupKind } from '../../generated/prisma/client';
import { BadRequestException } from '../../common/exceptions/http.exception';
import type { CreateTestDto, ImportIeltsWebReadingDto } from './dto/tests.dto';
import type { FullTestGraph } from './tests.query';

export function deriveQuestionTypeFromGroup(group: {
  kind: QuestionGroupKind | string;
  choices?: string[];
  instruction: string;
}): string {
  if (group.kind === 'tfng') {
    return group.choices?.[0] === 'YES' ? 'Yes / No / Not Given' : 'True / False / Not Given';
  }
  if (group.kind === 'mcq') return 'Multiple choice';
  if (group.kind === 'input') {
    if (/summary|notes|form below/i.test(group.instruction)) return 'Summary / notes completion';
    if (/sentence/i.test(group.instruction)) return 'Sentence completion';
    return 'Short answer';
  }
  if (group.kind === 'match') {
    if (/heading/i.test(group.instruction)) return 'Matching headings';
    if (/ending/i.test(group.instruction)) return 'Sentence endings';
    if (/list of people/i.test(group.instruction)) return 'Matching features';
    if (/list of words|summary/i.test(group.instruction)) return 'Summary (word bank)';
    return 'Matching information';
  }
  if (group.kind === 'essay') return 'Writing Essay';
  return 'Speaking Prompt';
}

export function inferIeltsModuleFromLabel(label: string): IeltsModule {
  const lower = label.toLowerCase();
  if (lower.includes('general')) return 'general_training';
  if (lower.includes('both')) return 'both';
  return 'academic';
}

export const toSlug = (id: string) =>
  id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function convertIeltsWebReadingToCreateDto(
  raw: ImportIeltsWebReadingDto,
  skill: 'reading' | 'listening' = 'reading',
): CreateTestDto {
  const errors: string[] = [];
  let expectedQuestionNumber = 1;

  for (const [partIndex, part] of raw.parts.entries()) {
    for (const sec of part.sections) {
      for (const q of sec.questions) {
        if (q.n !== expectedQuestionNumber) {
          errors.push(
            `Part ${partIndex + 1} question ${q.n}: expected sequential question number ${expectedQuestionNumber}`,
          );
        }
        expectedQuestionNumber += 1;

        const accepted = Array.isArray(q.answer) ? q.answer : [q.answer];
        if (sec.type !== 'input') {
          const allowedChoices =
            sec.type === 'mcq'
              ? (q.options ?? []).map((_, idx) => String.fromCharCode(65 + idx))
              : sec.type === 'tfng'
                ? (sec.choices ?? ['TRUE', 'FALSE', 'NOT GIVEN'])
                : (sec.options ?? []);
          if (
            allowedChoices.length > 0 &&
            !accepted.every((ans) => allowedChoices.includes(ans))
          ) {
            errors.push(
              `Question ${q.n}: answer ${JSON.stringify(accepted)} is not in choices ${JSON.stringify(allowedChoices)}`,
            );
          }
        }

        if (raw.validateEvidence !== false && q.teach?.evidence) {
          const ev = q.teach.evidence;
          const paragraphText = part.texts[ev.text]?.paragraphs[ev.paragraph]?.text;
          if (!paragraphText || !paragraphText.includes(ev.quote)) {
            errors.push(
              `Question ${q.n}: evidence quote "${ev.quote}" not found in text[${ev.text}].paragraphs[${ev.paragraph}]`,
            );
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    throw new BadRequestException('Invalid ReadingTest structure', { errors });
  }

  const slug = toSlug(raw.id);

  const resolvedModule = raw.ieltsModuleOverride ?? inferIeltsModuleFromLabel(raw.module);

  return {
    slug,
    title: raw.title,
    skill,
    module: resolvedModule,
    moduleLabel: raw.module,
    format: raw.kind === 'full' ? 'full_test' : 'single_section',
    difficulty: raw.difficulty ?? 'medium',
    durationSeconds: raw.minutes * 60,
    isPremium: raw.isPremium ?? false,
    isPublished: raw.isPublished ?? true,
    sections: raw.parts.map((part, partIdx) => ({
      sectionNumber: partIdx + 1,
      partKey: part.id,
      title: part.title,
      subtitle: part.subtitle,
      intro: part.intro ?? null,
      durationSeconds: Math.round((raw.minutes * 60) / raw.parts.length),
      passages: part.texts.map((txt, txtIdx) => ({
        passageOrder: txtIdx,
        title: txt.title,
        note: txt.note ?? null,
        paragraphs: txt.paragraphs,
      })),
      questionGroups: part.sections.map((qSec, groupIdx) => {
        const derivedType = deriveQuestionTypeFromGroup({
          kind: qSec.type,
          choices: qSec.choices,
          instruction: qSec.instruction,
        });
        return {
          groupOrder: groupIdx,
          kind: qSec.type,
          title: qSec.title,
          instruction: qSec.instruction,
          list: qSec.list ?? [],
          options: qSec.options ?? [],
          choices: qSec.choices ?? [],
          tech: qSec.tech ?? null,
          questions: qSec.questions.map((q) => {
            const accepted = Array.isArray(q.answer) ? q.answer : [q.answer];
            return {
              questionNumber: q.n,
              questionType: derivedType,
              prompt: q.text,
              options: q.options ?? [],
              answerKey: { accepted },
              teach: q.teach ?? null,
              explanation: q.teach ? `${q.teach.how} ${q.teach.think}`.trim() : null,
            };
          }),
        };
      }),
    })),
  };
}

/**
 * Converts a database Reading Test into the exact `ReadingTest` JSON format
 * consumed by `/document/mine/ielts-web` (`src/types/test.ts`).
 */
export function serializeToIeltsWebReadingFormat(test: FullTestGraph, includeAnswers = false) {
  return {
    id: test.slug,
    testUuid: test.id,
    kind: test.format === 'full_test' ? ('full' as const) : ('passage' as const),
    title: test.title,
    module:
      test.moduleLabel ??
      (test.module === 'general_training' ? 'General Training' : 'Academic'),
    minutes: Math.max(1, Math.round(test.durationSeconds / 60)),
    parts: test.sections.map((sec) => {
      // Fallback if a legacy test stored passageHtml without SectionPassage rows
      const texts =
        sec.passages.length > 0
          ? sec.passages.map((p) => ({
              title: p.title,
              ...(p.note ? { note: p.note } : {}),
              paragraphs: Array.isArray(p.paragraphs) ? p.paragraphs : [],
            }))
          : [
              {
                title: sec.title,
                paragraphs: [
                  {
                    id: '',
                    text:
                      typeof (sec.content as Record<string, unknown>)?.passageHtml === 'string'
                        ? String((sec.content as Record<string, unknown>).passageHtml).replace(
                            /<[^>]+>/g,
                            ' ',
                          )
                        : sec.title,
                  },
                ],
              },
            ];

      const groups =
        sec.questionGroups.length > 0
          ? sec.questionGroups.map((grp) => ({
              type:
                grp.kind === 'tfng' ||
                grp.kind === 'match' ||
                grp.kind === 'mcq' ||
                grp.kind === 'input'
                  ? grp.kind
                  : ('input' as const),
              title: grp.title,
              instruction: grp.instruction,
              ...(grp.list.length > 0 ? { list: grp.list } : {}),
              ...(grp.options.length > 0 ? { options: grp.options } : {}),
              ...(grp.choices.length > 0 ? { choices: grp.choices } : {}),
              ...(grp.tech ? { tech: grp.tech } : {}),
              questions: grp.questions.map((q) => {
                const rawKey = (q.answerKey ?? {}) as { accepted?: string[] };
                const accepted = Array.isArray(rawKey.accepted) ? rawKey.accepted : [];
                return {
                  id: q.id,
                  n: q.questionNumber,
                  text: q.prompt,
                  ...(q.options.length > 0 ? { options: q.options } : {}),
                  answer: includeAnswers
                    ? accepted.length === 1
                      ? accepted[0]!
                      : accepted
                    : '',
                  ...(includeAnswers && q.teach ? { teach: q.teach } : {}),
                };
              }),
            }))
          : [
              {
                type: 'input' as const,
                title: sec.subtitle ?? `Questions`,
                instruction: 'Answer the questions below.',
                questions: sec.questions.map((q) => {
                  const rawKey = (q.answerKey ?? {}) as { accepted?: string[] };
                  const accepted = Array.isArray(rawKey.accepted) ? rawKey.accepted : [];
                  return {
                    id: q.id,
                    n: q.questionNumber,
                    text: q.prompt,
                    ...(q.options.length > 0 ? { options: q.options } : {}),
                    answer: includeAnswers ? accepted : '',
                  };
                }),
              },
            ];

      return {
        id: sec.partKey ?? `S${sec.sectionNumber}`,
        sectionUuid: sec.id,
        title: sec.title,
        subtitle:
          sec.subtitle ??
          (sec.questions.length > 0
            ? `Questions ${sec.questions[0]!.questionNumber}–${sec.questions[sec.questions.length - 1]!.questionNumber}`
            : ''),
        ...(sec.intro ? { intro: sec.intro } : {}),
        texts,
        sections: groups,
      };
    }),
  };
}

/** Turns a test DTO into the rows to store, and counts its questions. */
export function normalizeCreateSections(dto: CreateTestDto) {
  let totalQuestions = 0;
  const questionTypeSet = new Set<string>();

  const normalizedSections = dto.sections.map((sec) => {
    const passages = (sec.passages ?? []).map((p, idx) => ({
      passageOrder: p.passageOrder ?? idx,
      title: p.title,
      note: p.note ?? null,
      paragraphs: p.paragraphs as unknown as Prisma.InputJsonValue,
    }));

    const groups = (sec.questionGroups ?? []).map((grp, grpIdx) => {
      const defaultType = deriveQuestionTypeFromGroup({
        kind: grp.kind,
        choices: grp.choices,
        instruction: grp.instruction,
      });

      const grpQuestions = grp.questions.map((q) => {
        const qType = q.questionType ?? defaultType;
        questionTypeSet.add(qType);
        totalQuestions += 1;

        const accepted = q.answerKey?.accepted
          ? q.answerKey.accepted
          : Array.isArray(q.answer)
            ? q.answer
            : typeof q.answer === 'string'
              ? [q.answer]
              : [];

        return {
          questionNumber: q.questionNumber,
          questionType: qType,
          prompt: q.prompt,
          options: q.options ?? [],
          metadata: (q.metadata ?? {}) as Prisma.InputJsonValue,
          answerKey: {
            accepted,
            ...(q.answerKey?.caseSensitive ? { caseSensitive: true } : {}),
          } as Prisma.InputJsonValue,
          teach: q.teach
            ? (q.teach as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
          explanation: q.explanation ?? null,
        };
      });

      return {
        groupOrder: grp.groupOrder ?? grpIdx,
        kind: grp.kind,
        title: grp.title,
        instruction: grp.instruction,
        list: grp.list ?? [],
        options: grp.options ?? [],
        choices: grp.choices ?? [],
        tech: grp.tech ?? null,
        questions: grpQuestions,
      };
    });

    // Standalone questions (not inside questionGroups)
    const groupedQuestionNumbers = new Set(
      groups.flatMap((g) => g.questions.map((q) => q.questionNumber)),
    );

    const standaloneQuestions = (sec.questions ?? [])
      .filter((q) => !groupedQuestionNumbers.has(q.questionNumber))
      .map((q) => {
        const qType = q.questionType ?? 'Short answer';
        questionTypeSet.add(qType);
        totalQuestions += 1;

        const accepted = q.answerKey?.accepted
          ? q.answerKey.accepted
          : Array.isArray(q.answer)
            ? q.answer
            : typeof q.answer === 'string'
              ? [q.answer]
              : [];

        return {
          questionNumber: q.questionNumber,
          questionType: qType,
          prompt: q.prompt,
          options: q.options ?? [],
          metadata: (q.metadata ?? {}) as Prisma.InputJsonValue,
          answerKey: {
            accepted,
            ...(q.answerKey?.caseSensitive ? { caseSensitive: true } : {}),
          } as Prisma.InputJsonValue,
          teach: q.teach
            ? (q.teach as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
          explanation: q.explanation ?? null,
        };
      });

    return {
      sectionNumber: sec.sectionNumber,
      partKey: sec.partKey ?? `S${sec.sectionNumber}`,
      title: sec.title,
      subtitle: sec.subtitle ?? null,
      intro: sec.intro ?? null,
      durationSeconds: sec.durationSeconds ?? null,
      audioUrl: sec.audioUrl ?? null,
      transcript: sec.transcript ?? null,
      answerKey: (sec.answerKey ?? {}) as Prisma.InputJsonValue,
      content: (sec.content ?? {}) as Prisma.InputJsonValue,
      passages,
      groups,
      standaloneQuestions,
    };
  });

  if (dto.skill === 'writing' && questionTypeSet.size === 0) {
    questionTypeSet.add('Writing Task');
  }
  if (dto.skill === 'speaking' && questionTypeSet.size === 0) {
    questionTypeSet.add('Speaking Interview');
  }

  return {
    totalQuestions,
    questionTypes: Array.from(questionTypeSet),
    normalizedSections,
  };
}
