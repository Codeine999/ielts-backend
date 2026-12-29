import { countWords } from '../../../common/utils/rubric-grader.util';
import { ImportIeltsWebReadingDtoSchema } from '../../tests/dto/tests.dto';
import {
  convertIeltsWebReadingToCreateDto,
  inferIeltsModuleFromLabel,
  serializeToIeltsWebReadingFormat,
} from '../../tests/tests.mapper';
import { defineSkillContent, expectCount, expectRange } from '../core/skill-content';

export const readingContent = defineSkillContent({
  skill: 'reading',
  schema: ImportIeltsWebReadingDtoSchema,
  toTest: (content) => convertIeltsWebReadingToCreateDto(content),
  fromTest: serializeToIeltsWebReadingFormat,
  review: (content) => {
    if (content.kind !== 'full') return [];
    const academic = (content.ieltsModuleOverride ?? inferIeltsModuleFromLabel(content.module)) === 'academic';
    const words = content.parts
      .flatMap((part) => part.texts.flatMap((text) => text.paragraphs))
      .reduce((sum, paragraph) => sum + countWords(paragraph.text), 0);
    return [
      ...expectCount('sections', content.parts.length, 3),
      ...expectCount('questions', content.parts.flatMap((p) => p.sections.flatMap((s) => s.questions)).length, 40),
      ...expectCount('minutes', content.minutes, 60),
      ...(academic ? expectRange('words in all passages', words, 2150, 2750) : []),
    ];
  },
});
