import type { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { ForbiddenException, NotFoundException } from '../../common/exceptions/http.exception';
import type { ListMistakesQuery, UpdateMistakeDto } from './dto/mistakes.dto';

export class MistakesService {
  constructor(private readonly prisma: PrismaService) {}

  async listMistakes(
    userId: string,
    query: ListMistakesQuery,
  ) {
    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.MistakeEntryWhereInput = {
      userId,
      ...(query.skill ? { skill: query.skill } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.questionType ? { questionType: query.questionType } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.mistakeEntry.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ wrongCount: 'desc' }, { updatedAt: 'desc' }],
        include: {
          question: {
            include: {
              section: {
                select: {
                  id: true,
                  sectionNumber: true,
                  title: true,
                  test: {
                    select: { id: true, slug: true, title: true, module: true },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.mistakeEntry.count({ where }),
    ]);

    return {
      items: items.map((m) => {
        const rawKey = (m.question.answerKey ?? {}) as { accepted?: string[] };
        return {
          id: m.id,
          skill: m.skill,
          questionType: m.questionType,
          wrongCount: m.wrongCount,
          lastUserAnswer: m.lastUserAnswer,
          userNote: m.userNote,
          status: m.status,
          masteredAt: m.masteredAt ? m.masteredAt.toISOString() : null,
          updatedAt: m.updatedAt.toISOString(),
          question: {
            id: m.question.id,
            questionNumber: m.question.questionNumber,
            prompt: m.question.prompt,
            options: m.question.options,
            acceptedAnswers: Array.isArray(rawKey.accepted) ? rawKey.accepted : [],
            teach: m.question.teach,
            explanation: m.question.explanation,
            section: m.question.section,
          },
        };
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async updateMistake(
    userId: string,
    mistakeId: string,
    dto: UpdateMistakeDto,
  ) {
    const existing = await this.prisma.mistakeEntry.findUnique({
      where: { id: mistakeId },
    });
    if (!existing) {
      throw new NotFoundException('Mistake entry not found');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this mistake entry');
    }

    const updated = await this.prisma.mistakeEntry.update({
      where: { id: mistakeId },
      data: {
        ...(dto.userNote !== undefined ? { userNote: dto.userNote } : {}),
        ...(dto.status !== undefined
          ? {
              status: dto.status,
              masteredAt: dto.status === 'mastered' ? new Date() : null,
            }
          : {}),
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      userNote: updated.userNote,
      masteredAt: updated.masteredAt ? updated.masteredAt.toISOString() : null,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteMistake(userId: string, mistakeId: string) {
    const existing = await this.prisma.mistakeEntry.findUnique({
      where: { id: mistakeId },
    });
    if (!existing) {
      throw new NotFoundException('Mistake entry not found');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this mistake entry');
    }

    await this.prisma.mistakeEntry.delete({ where: { id: mistakeId } });
    return { deleted: true, id: mistakeId };
  }
}
