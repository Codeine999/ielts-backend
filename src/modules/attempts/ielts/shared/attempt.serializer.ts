import type { StudyGoal } from '../../../../generated/prisma/client';
import { withoutSampleAnswer } from '../../../../common/utils/task-grading.util';
import type { AttemptWithDetails } from './attempt.types';
import { GRADERS } from './graders';
import { selectedPartsOf } from './sections';

function buildGoalComparison(
  skill: AttemptWithDetails['skill'],
  achievedBand: number | null,
  activeGoal: StudyGoal | null,
) {
  if (!activeGoal) return null;

  const targetSkillBandRaw = GRADERS[skill].targetBand(activeGoal);

  const targetBand =
    targetSkillBandRaw !== null
      ? Number(targetSkillBandRaw)
      : Number(activeGoal.targetOverallBand);

  const gap =
    achievedBand !== null ? Math.round((targetBand - achievedBand) * 10) / 10 : null;

  return {
    goalId: activeGoal.id,
    skill,
    targetOverallBand: Number(activeGoal.targetOverallBand),
    targetSkillBand: targetBand,
    achievedBand,
    gap: gap !== null ? Math.max(0, gap) : null,
    signedDelta:
      achievedBand !== null ? Math.round((achievedBand - targetBand) * 10) / 10 : null,
    isTargetMet: achievedBand !== null ? achievedBand >= targetBand : null,
  };
}

/** What the client gets: the paper without answers while the exam is open, the review afterwards. */
export function serializeAttemptDetail(
  attempt: AttemptWithDetails,
  activeGoal: StudyGoal | null,
) {
  const isCompleted =
    attempt.status === 'submitted' || attempt.status === 'graded';
  const answerByQuestionId = new Map(attempt.answers.map((a) => [a.questionId, a]));
  const submissionBySectionId = new Map(attempt.submissions.map((s) => [s.sectionId, s]));

  const selectedParts = selectedPartsOf(attempt);

  const activeSectionIds = new Set(
    selectedParts
      .map((idx) => attempt.test.sections[idx]?.id)
      .filter((id): id is string => Boolean(id)),
  );

  const bandScoreNum = attempt.bandScore !== null ? Number(attempt.bandScore) : null;

  const questionReviews = isCompleted
    ? attempt.test.sections
        .filter((sec) => activeSectionIds.has(sec.id))
        .flatMap((sec) =>
          sec.questions.map((q) => {
            const ans = answerByQuestionId.get(q.id);
            const rawKey = (q.answerKey ?? {}) as { accepted?: string[]; caseSensitive?: boolean };
            return {
              questionId: q.id,
              sectionId: sec.id,
              sectionNumber: sec.sectionNumber,
              questionNumber: q.questionNumber,
              questionType: q.questionType,
              prompt: q.prompt,
              options: q.options,
              userAnswer: ans?.userAnswer ?? null,
              isFlagged: ans?.isFlagged ?? false,
              crossedOptions: ans?.crossedOptions ?? [],
              isCorrect: ans?.isCorrect ?? false,
              acceptedAnswers: Array.isArray(rawKey.accepted) ? rawKey.accepted : [],
              teach: q.teach ?? null,
              explanation: q.explanation ?? null,
            };
          }),
        )
    : undefined;

  return {
    id: attempt.id,
    userId: attempt.userId,
    guestSessionId: attempt.guestSessionId,
    testId: attempt.testId,
    testSlug: attempt.test.slug,
    testTitle: attempt.test.title,
    module: attempt.test.module,
    format: attempt.test.format,
    sectionId: attempt.sectionId,
    selectedParts,
    skill: attempt.skill,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    isTimed: attempt.isTimed,
    timeSpentSeconds: attempt.timeSpentSeconds,
    remainingSeconds: attempt.remainingSeconds,
    pausedAt: attempt.pausedAt ? attempt.pausedAt.toISOString() : null,
    totalQuestions: attempt.totalQuestions,
    answeredCount: attempt.answeredCount,
    correctCount: isCompleted ? attempt.correctCount : null,
    bandScore: isCompleted ? bandScoreNum : null,
    highlights: attempt.highlights,
    strokes: attempt.strokes,
    resultBreakdown: isCompleted ? attempt.resultBreakdown : null,
    startedAt: attempt.startedAt.toISOString(),
    submittedAt: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
    savedAnswers: attempt.answers.map((a) => ({
      questionId: a.questionId,
      questionNumber: a.question.questionNumber,
      userAnswer: a.userAnswer,
      isFlagged: a.isFlagged,
      crossedOptions: a.crossedOptions,
      ...(isCompleted ? { isCorrect: a.isCorrect } : {}),
    })),
    submissions: attempt.submissions.map((sub) => {
      const sec = attempt.test.sections.find((s) => s.id === sub.sectionId);
      return {
        id: sub.id,
        sectionId: sub.sectionId,
        sectionNumber: sec?.sectionNumber ?? null,
        sectionTitle: sec?.title ?? null,
        essayText: sub.essayText,
        wordCount: sub.wordCount,
        audioUrl: sub.audioUrl,
        audioDurationSeconds: sub.audioDurationSeconds,
        transcript: sub.transcript,
        rubricScores: isCompleted || sub.gradedAt ? sub.rubricScores : {},
        aiFeedback: isCompleted
          ? sub.aiFeedback
          : sub.gradedAt
            ? withoutSampleAnswer(sub.aiFeedback)
            : {},
        aiModel: sub.aiModel,
        gradedAt: sub.gradedAt ? sub.gradedAt.toISOString() : null,
        ...(isCompleted && sec ? { answerKey: sec.answerKey } : {}),
      };
    }),
    ...(isCompleted
      ? {
          questionReviews,
          ...GRADERS[attempt.skill].review?.(
            attempt.test.sections.filter((sec) => activeSectionIds.has(sec.id)),
          ),
          goalProgress: buildGoalComparison(attempt.skill, bandScoreNum, activeGoal),
        }
      : {
          sections: attempt.test.sections
            .filter((sec) => activeSectionIds.has(sec.id))
            .map((sec) => ({
              id: sec.id,
              sectionNumber: sec.sectionNumber,
              partKey: sec.partKey,
              title: sec.title,
              subtitle: sec.subtitle,
              intro: sec.intro,
              durationSeconds: sec.durationSeconds,
              audioUrl: sec.audioUrl,
              content: sec.content,
              draftEssay: submissionBySectionId.get(sec.id)?.essayText ?? null,
              passages: sec.passages,
              questionGroups: sec.questionGroups.map((grp) => ({
                id: grp.id,
                groupOrder: grp.groupOrder,
                kind: grp.kind,
                title: grp.title,
                instruction: grp.instruction,
                list: grp.list,
                options: grp.options,
                choices: grp.choices,
                tech: grp.tech,
                questions: grp.questions.map((q) => ({
                  id: q.id,
                  questionNumber: q.questionNumber,
                  questionType: q.questionType,
                  prompt: q.prompt,
                  options: q.options,
                  metadata: q.metadata,
                })),
              })),
            })),
        }),
  };
}
