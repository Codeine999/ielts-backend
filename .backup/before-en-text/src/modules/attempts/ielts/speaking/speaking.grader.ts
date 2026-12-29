import { taskResults } from '../../../../common/utils/task-grading.util';
import type { SkillGrader } from '../shared/skill-grader';

export const speakingGrader: SkillGrader = {
  targetBand: (goal) => goal.targetSpeakingBand,
  countAnswered: (tx, attemptId) => tx.speakingResponse.count({ where: { attemptId } }),

  // Grading is done by /api/ai-grading; submitting calls no grader.
  async submit(tx, { attempt, parts, timeSpentSeconds, now }) {
    const sections = parts.map((item) => item.section);
    const { tasks, bandScore } = await taskResults(tx, 'speaking', attempt.id, sections);
    await tx.testAttempt.update({
      where: { id: attempt.id },
      data: {
        status: bandScore === null ? 'submitted' : 'graded',
        submittedAt: now,
        timeSpentSeconds,
        bandScore,
        resultBreakdown: { tasks, usedMs: timeSpentSeconds * 1000 },
      },
    });
  },
};
