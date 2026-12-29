import type { Prisma } from '../../../../generated/prisma/client';
import { gradeObjectiveAnswer } from '../../../../common/utils/answer-grader.util';
import { calculateObjectiveAttemptBand, estimateObjectiveBand } from '../../../../common/utils/band-calculator.util';
import { countAnswers, type SkillGrader } from './skill-grader';

/** Reading and Listening: numbered questions marked against an answer key. */
export const objectiveGrader = (
  skill: 'reading' | 'listening',
  targetBand: SkillGrader['targetBand'],
): SkillGrader => ({
  targetBand,
  countAnswered: countAnswers,

  async submit(tx, { actor, attempt, parts, patches, dto, timeSpentSeconds, now }) {
    const existingAnswersMap = new Map(attempt.answers.map((a) => [a.questionId, a]));
    let totalQuestions = 0;
    let answeredCount = 0;
    let correctCount = 0;

    const partsBreakdown: Record<
      number,
      { score: number; max: number; title: string; sectionNumber: number }
    > = {};
    const typesBreakdown: Record<string, { score: number; max: number }> = {};
    const questionsMap: Record<number, boolean> = {};

    for (const { partIndex, section } of parts) {
      partsBreakdown[partIndex] = {
        score: 0,
        max: 0,
        title: section.title,
        sectionNumber: section.sectionNumber,
      };

      for (const q of section.questions) {
        const patch = patches.get(q.id);
        const existing = existingAnswersMap.get(q.id);

        const finalUserAnswer =
          patch?.userAnswer !== undefined
            ? patch.userAnswer
            : (existing?.userAnswer ?? null);
        const finalFlagged =
          patch?.isFlagged !== undefined ? patch.isFlagged : (existing?.isFlagged ?? false);
        const finalCrossed =
          patch?.crossedOptions !== undefined
            ? patch.crossedOptions
            : (existing?.crossedOptions ?? []);

        const hasNonEmptyAnswer =
          finalUserAnswer !== null && finalUserAnswer.trim().length > 0;
        if (hasNonEmptyAnswer) {
          answeredCount += 1;
        }

        const isCorrect = gradeObjectiveAnswer(finalUserAnswer, q.answerKey);
        totalQuestions += 1;
        if (isCorrect) {
          correctCount += 1;
          partsBreakdown[partIndex]!.score += 1;
        }
        partsBreakdown[partIndex]!.max += 1;

        const typeBucket = (typesBreakdown[q.questionType] ??= { score: 0, max: 0 });
        typeBucket.max += 1;
        if (isCorrect) typeBucket.score += 1;

        questionsMap[q.questionNumber] = isCorrect;

        await tx.attemptAnswer.upsert({
          where: {
            attemptId_questionId: {
              attemptId: attempt.id,
              questionId: q.id,
            },
          },
          update: {
            userAnswer: finalUserAnswer,
            isFlagged: finalFlagged,
            crossedOptions: finalCrossed,
            isCorrect,
          },
          create: {
            attemptId: attempt.id,
            questionId: q.id,
            userAnswer: finalUserAnswer,
            isFlagged: finalFlagged,
            crossedOptions: finalCrossed,
            isCorrect,
          },
        });

        // Sync Mistake Bank for authenticated users
        if (actor.type === 'user') {
          if (!isCorrect) {
            await tx.mistakeEntry.upsert({
              where: {
                userId_questionId: {
                  userId: actor.userId,
                  questionId: q.id,
                },
              },
              update: {
                wrongCount: { increment: 1 },
                lastAttemptId: attempt.id,
                lastUserAnswer: finalUserAnswer,
                status: 'unreviewed',
                masteredAt: null,
              },
              create: {
                userId: actor.userId,
                questionId: q.id,
                lastAttemptId: attempt.id,
                skill: attempt.skill,
                questionType: q.questionType,
                wrongCount: 1,
                lastUserAnswer: finalUserAnswer,
                status: 'unreviewed',
              },
            });
          }
        }
      }
    }

    const officialBand = calculateObjectiveAttemptBand({
      skill,
      module: attempt.test.module,
      format: attempt.test.format,
      sectionId: attempt.sectionId,
      correctCount,
      totalQuestions,
    });

    // Single sections have no official band, so the result carries an estimate instead
    const estimatedBand =
      officialBand ??
      estimateObjectiveBand({
        skill,
        module: attempt.test.module,
        correctCount,
        totalQuestions,
      });

    const resultBreakdown = {
      score: correctCount,
      max: totalQuestions,
      percentage:
        totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 1000) / 10 : 0,
      estimatedBand,
      parts: partsBreakdown,
      types: typesBreakdown,
      questions: questionsMap,
      usedMs: timeSpentSeconds * 1000,
    };

    await tx.testAttempt.update({
      where: { id: attempt.id },
      data: {
        status: 'graded',
        submittedAt: now,
        timeSpentSeconds,
        ...(dto?.remainingSeconds !== undefined
          ? { remainingSeconds: dto.remainingSeconds }
          : {}),
        ...(dto?.highlights !== undefined
          ? { highlights: dto.highlights as Prisma.InputJsonValue }
          : {}),
        ...(dto?.strokes !== undefined
          ? { strokes: dto.strokes as Prisma.InputJsonValue }
          : {}),
        totalQuestions,
        answeredCount,
        correctCount,
        bandScore: officialBand,
        resultBreakdown: resultBreakdown as unknown as Prisma.InputJsonValue,
      },
    });
  },
});
