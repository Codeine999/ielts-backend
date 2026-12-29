import { isUuid } from '../../../../common/utils/uuid.util';
import type { FullTestGraph } from '../../../tests/tests.query';
import type { AnswerPatch, AttemptWithDetails } from './attempt.types';
import type { SaveAttemptProgressDto, SubmitAttemptDto } from './attempts.dto';

/** The many shapes a request may send answers in, as one patch per question. */
export function normalizeIncomingAnswers(
  test: FullTestGraph,
  dto?: SaveAttemptProgressDto | SubmitAttemptDto,
  saved: AttemptWithDetails['answers'] = [],
): Map<string, AnswerPatch> {
  const patches = new Map<string, AnswerPatch>();
  if (!dto) return patches;

  const byId = new Map<string, { id: string; questionNumber: number }>();
  const byNumber = new Map<number, { id: string; questionNumber: number }>();

  for (const sec of test.sections) {
    for (const q of sec.questions) {
      byId.set(q.id, { id: q.id, questionNumber: q.questionNumber });
      byNumber.set(q.questionNumber, { id: q.id, questionNumber: q.questionNumber });
    }
  }

  if (dto.answersMap) {
    for (const [key, val] of Object.entries(dto.answersMap)) {
      const matched = isUuid(key) ? byId.get(key) : byNumber.get(Number(key));
      if (!matched) continue;
      patches.set(matched.id, {
        ...(patches.get(matched.id) ?? { questionId: matched.id }),
        userAnswer: val,
      });
    }
  }

  if (dto.flags) {
    const flaggedNumbers = new Set(dto.flags);
    // `flags` is the complete list, so a saved flag that is missing from it was removed.
    for (const answer of saved) {
      if (!answer.isFlagged || flaggedNumbers.has(answer.question.questionNumber)) continue;
      patches.set(answer.questionId, {
        ...(patches.get(answer.questionId) ?? { questionId: answer.questionId }),
        isFlagged: false,
      });
    }
    for (const [qNum, qRef] of byNumber.entries()) {
      if (flaggedNumbers.has(qNum)) {
        patches.set(qRef.id, {
          ...(patches.get(qRef.id) ?? { questionId: qRef.id }),
          isFlagged: true,
        });
      }
    }
  }

  if (dto.crossedMap) {
    for (const [key, crossedList] of Object.entries(dto.crossedMap)) {
      const matched = isUuid(key) ? byId.get(key) : byNumber.get(Number(key));
      if (!matched) continue;
      patches.set(matched.id, {
        ...(patches.get(matched.id) ?? { questionId: matched.id }),
        crossedOptions: crossedList,
      });
    }
  }

  if (dto.answers) {
    for (const item of dto.answers) {
      const matched = item.questionId
        ? byId.get(item.questionId)
        : item.questionNumber !== undefined
          ? byNumber.get(item.questionNumber)
          : undefined;
      if (!matched) continue;
      const prev = patches.get(matched.id) ?? { questionId: matched.id };
      patches.set(matched.id, {
        questionId: matched.id,
        userAnswer: item.userAnswer !== undefined ? item.userAnswer : prev.userAnswer,
        isFlagged: item.isFlagged !== undefined ? item.isFlagged : prev.isFlagged,
        crossedOptions:
          item.crossedOptions !== undefined ? item.crossedOptions : prev.crossedOptions,
      });
    }
  }

  return patches;
}
