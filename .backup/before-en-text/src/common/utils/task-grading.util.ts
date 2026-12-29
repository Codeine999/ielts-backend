import type { IeltsSkill, Prisma } from '../../generated/prisma/client';
import { roundToIeltsBand } from './band-calculator.util';

/*
 * Writing and Speaking attempts are made of tasks that are graded one at a time.
 * in_progress: still editable, even if a task has been graded
 * submitted:   closed, at least one task is waiting for a grade
 * graded:      closed, every task has a grade
 */

/** aiModel of a writing task sent in empty: scored 0 without asking a grader. */
export const NOT_ATTEMPTED_MODEL = 'not_attempted';

/** Columns of a task whose text changed after it was graded. */
export const clearedGrade = { gradedAt: null, rubricScores: {}, aiFeedback: {}, aiModel: null };

/** Submitting, autosaving and grading one attempt wait for each other until the transaction ends. */
export const lockAttempt = (tx: Prisma.TransactionClient, attemptId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${attemptId}, 0))`;

/** The sections this attempt covers. `sections` must be in section order. */
export function attemptSections<T extends { id: string }>(
  attempt: { selectedParts: number[]; sectionId: string | null },
  sections: T[],
): T[] {
  if (attempt.selectedParts.length > 0) {
    return sections.filter((_, index) => attempt.selectedParts.includes(index));
  }
  return attempt.sectionId ? sections.filter((s) => s.id === attempt.sectionId) : sections;
}

/** The sample answer stays hidden while the essay can still be edited. */
export function withoutSampleAnswer<T>(feedback: T): T {
  if (!feedback || typeof feedback !== 'object') return feedback;
  return { ...feedback, sampleAnswer: null };
}

/**
 * Grades of the attempt's tasks so far. `bandScore` stays null until every task has one.
 * IELTS counts Writing Task 2 twice as much as Task 1.
 */
export async function taskResults(
  tx: Prisma.TransactionClient,
  skill: IeltsSkill,
  attemptId: string,
  sections: { id: string; sectionNumber: number; title: string }[],
) {
  const submissions = await tx.attemptSubmission.findMany({ where: { attemptId } });
  const tasks = sections.flatMap((section) => {
    const task = submissions.find((s) => s.sectionId === section.id);
    if (!task?.gradedAt) return [];
    const scores = Object.values(task.rubricScores as Record<string, unknown>).filter(
      (v): v is number => typeof v === 'number',
    );
    return [
      {
        sectionNumber: section.sectionNumber,
        title: section.title,
        bandScore: scores.length ? roundToIeltsBand(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
        wordCount: task.wordCount ?? 0,
      },
    ];
  });

  if (tasks.length < sections.length || tasks.length === 0) return { tasks, bandScore: null };

  const weight = (sectionNumber: number) => (skill === 'writing' && sectionNumber === 2 ? 2 : 1);
  const total = tasks.reduce((sum, t) => sum + t.bandScore * weight(t.sectionNumber), 0);
  const weights = tasks.reduce((sum, t) => sum + weight(t.sectionNumber), 0);
  return { tasks, bandScore: roundToIeltsBand(total / weights) };
}
