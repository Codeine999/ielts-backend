import type { Prisma } from '../../generated/prisma/client';

/** The whole paper: sections, passages, question groups and questions, in reading order. */
export const fullTestInclude = {
  sections: {
    orderBy: { sectionNumber: 'asc' as const },
    include: {
      passages: {
        orderBy: { passageOrder: 'asc' as const },
      },
      questionGroups: {
        orderBy: { groupOrder: 'asc' as const },
        include: {
          questions: {
            orderBy: { questionNumber: 'asc' as const },
          },
        },
      },
      questions: {
        orderBy: { questionNumber: 'asc' as const },
      },
    },
  },
} satisfies Prisma.TestInclude;

export type FullTestGraph = Prisma.TestGetPayload<{
  include: typeof fullTestInclude;
}>;
