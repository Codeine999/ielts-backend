import type { Prisma } from '../../../../generated/prisma/client';
import { fullTestInclude } from '../../../tests/tests.query';

export const attemptWithDetailsInclude = {
  test: {
    include: fullTestInclude,
  },
  section: true,
  answers: {
    orderBy: {
      question: {
        questionNumber: 'asc' as const,
      },
    },
    include: {
      question: true,
    },
  },
  submissions: {
    orderBy: {
      section: {
        sectionNumber: 'asc' as const,
      },
    },
    include: {
      section: true,
    },
  },
} satisfies Prisma.TestAttemptInclude;

export type AttemptWithDetails = Prisma.TestAttemptGetPayload<{
  include: typeof attemptWithDetailsInclude;
}>;

export type AttemptSection = AttemptWithDetails['test']['sections'][number];

export interface AnswerPatch {
  questionId: string;
  userAnswer?: string | null;
  isFlagged?: boolean;
  crossedOptions?: string[];
}
