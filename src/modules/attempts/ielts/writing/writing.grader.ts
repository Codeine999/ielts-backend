import type { Prisma } from '../../../../generated/prisma/client';
import { countWords, evaluateWritingSubmission } from '../../../../common/utils/rubric-grader.util';
import { clearedGrade, NOT_ATTEMPTED_MODEL, taskResults } from '../../../../common/utils/task-grading.util';
import type { AttemptWithDetails } from '../shared/attempt.types';
import type { SubmitAttemptDto } from '../shared/attempts.dto';
import type { SkillGrader } from '../shared/skill-grader';

export const writingGrader: SkillGrader = {
  targetBand: (goal) => goal.targetWritingBand,

  async saveDraft(tx, attempt, dto) {
    for (const essay of dto.essays ?? []) {
      const targetSec = essay.sectionId
        ? attempt.test.sections.find((s) => s.id === essay.sectionId)
        : essay.sectionNumber !== undefined
          ? attempt.test.sections.find((s) => s.sectionNumber === essay.sectionNumber)
          : undefined;
      if (!targetSec) continue;

      const wc = countWords(essay.essayText);
      const stored = await tx.attemptSubmission.findUnique({
        where: { attemptId_sectionId: { attemptId: attempt.id, sectionId: targetSec.id } },
      });
      const edited = stored !== null && stored.essayText !== essay.essayText;
      await tx.attemptSubmission.upsert({
        where: {
          attemptId_sectionId: {
            attemptId: attempt.id,
            sectionId: targetSec.id,
          },
        },
        update: {
          essayText: essay.essayText,
          wordCount: wc,
          ...(edited ? clearedGrade : {}),
        },
        create: {
          attemptId: attempt.id,
          sectionId: targetSec.id,
          essayText: essay.essayText,
          wordCount: wc,
        },
      });
    }
  },

  countAnswered: (tx, attemptId) => tx.attemptSubmission.count({ where: { attemptId, wordCount: { gt: 0 } } }),

  // Tasks are graded one by one by /api/ai-grading; submitting calls no grader.
  async submit(tx, { attempt, parts, dto, timeSpentSeconds, now }) {
    const sections = parts.map((item) => item.section);
    const answeredCount = await storeSubmittedEssays(tx, attempt, sections, dto, now);
    const { tasks, bandScore } = await taskResults(tx, 'writing', attempt.id, sections);
    await tx.testAttempt.update({
      where: { id: attempt.id },
      data: {
        status: bandScore === null ? 'submitted' : 'graded',
        submittedAt: now,
        timeSpentSeconds,
        totalQuestions: sections.length,
        answeredCount,
        bandScore,
        resultBreakdown: { tasks, usedMs: timeSpentSeconds * 1000 },
      },
    });
  },
};

/**
 * Saves the essays as they were handed in and returns how many are not empty.
 * An empty task is scored 0 here, so it is never sent to a grader.
 */
async function storeSubmittedEssays(
  tx: Prisma.TransactionClient,
  attempt: AttemptWithDetails,
  sections: AttemptWithDetails['test']['sections'],
  dto: SubmitAttemptDto | undefined,
  now: Date,
) {
  const sent = new Map<string, string>();
  for (const item of dto?.essays ?? []) {
    const target = item.sectionId
      ? attempt.test.sections.find((s) => s.id === item.sectionId)
      : attempt.test.sections.find((s) => s.sectionNumber === item.sectionNumber);
    if (target) sent.set(target.id, item.essayText);
  }

  const stored = await tx.attemptSubmission.findMany({ where: { attemptId: attempt.id } });
  let answered = 0;

  for (const section of sections) {
    const previous = stored.find((s) => s.sectionId === section.id);
    const essayText = sent.get(section.id) ?? previous?.essayText ?? '';
    const wordCount = countWords(essayText);
    if (wordCount > 0) answered += 1;
    // An unchanged essay keeps the grade it may already have.
    if (wordCount > 0 && previous?.essayText === essayText) continue;

    let grade: Partial<Prisma.AttemptSubmissionUncheckedCreateInput> = clearedGrade;
    if (wordCount === 0) {
      const empty = evaluateWritingSubmission({
        essayText: '',
        sectionNumber: section.sectionNumber,
        sectionAnswerKey: section.answerKey,
      });
      grade = {
        rubricScores: empty.rubricScores as unknown as Prisma.InputJsonValue,
        aiFeedback: empty.feedback as unknown as Prisma.InputJsonValue,
        aiModel: NOT_ATTEMPTED_MODEL,
        gradedAt: now,
      };
    }

    const data = { ...grade, essayText, wordCount };
    await tx.attemptSubmission.upsert({
      where: { attemptId_sectionId: { attemptId: attempt.id, sectionId: section.id } },
      update: data,
      create: { ...data, attemptId: attempt.id, sectionId: section.id },
    });
  }

  return answered;
}
