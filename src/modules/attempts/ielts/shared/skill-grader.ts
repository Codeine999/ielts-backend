import type { Prisma, StudyGoal } from '../../../../generated/prisma/client';
import type { RequestActor } from '../../../../common/guards/auth.guard';
import type { AnswerPatch, AttemptSection, AttemptWithDetails } from './attempt.types';
import type { SaveAttemptProgressDto, SubmitAttemptDto } from './attempts.dto';

export interface SubmitContext {
  actor: RequestActor;
  attempt: AttemptWithDetails;
  parts: { partIndex: number; section: AttemptSection }[];
  patches: Map<string, AnswerPatch>;
  dto?: SubmitAttemptDto;
  timeSpentSeconds: number;
  now: Date;
}

/** What differs between the skills. `AttemptsService` does everything else. */
export interface SkillGrader {
  /** The band of a study goal that this skill is compared with. */
  targetBand(goal: StudyGoal): Prisma.Decimal | null;
  /** Saves what only this skill keeps while the exam is open. */
  saveDraft?(tx: Prisma.TransactionClient, attempt: AttemptWithDetails, dto: SaveAttemptProgressDto): Promise<void>;
  /** How many questions or tasks have something in them. */
  countAnswered(tx: Prisma.TransactionClient, attemptId: string): Promise<number>;
  /** Marks a handed-in attempt and writes the result onto it. */
  submit(tx: Prisma.TransactionClient, context: SubmitContext): Promise<void>;
  /** What the review of a finished attempt adds. */
  review?(sections: AttemptSection[]): Record<string, unknown>;
}

export const countAnswers = (tx: Prisma.TransactionClient, attemptId: string) =>
  tx.attemptAnswer.count({ where: { attemptId, userAnswer: { not: null }, NOT: { userAnswer: '' } } });
