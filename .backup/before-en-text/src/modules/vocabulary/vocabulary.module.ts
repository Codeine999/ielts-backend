import { Elysia } from 'elysia';
import { z } from 'zod';
import { booleanString } from '../../common/utils/zod.util';
import type { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '../../common/exceptions/http.exception';
import { isUuid } from '../../common/utils/uuid.util';

// Spaced repetition intervals in milliseconds by masteryLevel (0..5)
const SRS_INTERVALS_MS: readonly number[] = [
  10 * 60_000, // Level 0 -> 10 minutes
  24 * 3_600_000, // Level 1 -> 1 day
  3 * 24 * 3_600_000, // Level 2 -> 3 days
  7 * 24 * 3_600_000, // Level 3 -> 7 days
  14 * 24 * 3_600_000, // Level 4 -> 14 days
  30 * 24 * 3_600_000, // Level 5 -> 30 days
];

export class VocabularyService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeItem(item: {
    id: string;
    word: string;
    meaning: string | null;
    partOfSpeech: string | null;
    contextSentence: string | null;
    sourceTestId: string | null;
    masteryLevel: number;
    nextReviewAt: Date;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      ...item,
      isDue: item.nextReviewAt <= new Date(),
      nextReviewAt: item.nextReviewAt.toISOString(),
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  async listVocabulary(
    userId: string,
    query: { search?: string; dueOnly?: boolean; page?: number; limit?: number },
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const skip = (page - 1) * limit;

    const where: Prisma.VocabularyItemWhereInput = {
      userId,
      ...(query.dueOnly ? { nextReviewAt: { lte: new Date() } } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { word: { contains: query.search.trim(), mode: 'insensitive' } },
              { meaning: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total, dueCount] = await Promise.all([
      this.prisma.vocabularyItem.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ nextReviewAt: 'asc' }, { word: 'asc' }],
      }),
      this.prisma.vocabularyItem.count({ where }),
      this.prisma.vocabularyItem.count({
        where: { userId, nextReviewAt: { lte: new Date() } },
      }),
    ]);

    return {
      dueCount,
      items: items.map((item) => this.serializeItem(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async upsertWord(
    userId: string,
    dto: {
      word: string;
      meaning?: string | null;
      partOfSpeech?: string | null;
      contextSentence?: string | null;
      sourceTestId?: string | null;
    },
  ) {
    const normalizedWord = dto.word.trim().toLowerCase();
    if (!normalizedWord) {
      throw new BadRequestException('word cannot be empty');
    }

    let resolvedSourceTestId: string | null = null;
    if (dto.sourceTestId) {
      const test = await this.prisma.test.findFirst({
        where: isUuid(dto.sourceTestId)
          ? { id: dto.sourceTestId }
          : { slug: dto.sourceTestId },
      });
      resolvedSourceTestId = test?.id ?? null;
    }

    const item = await this.prisma.vocabularyItem.upsert({
      where: {
        userId_word: {
          userId,
          word: normalizedWord,
        },
      },
      update: {
        ...(dto.meaning !== undefined ? { meaning: dto.meaning } : {}),
        ...(dto.partOfSpeech !== undefined ? { partOfSpeech: dto.partOfSpeech } : {}),
        ...(dto.contextSentence !== undefined ? { contextSentence: dto.contextSentence } : {}),
        ...(resolvedSourceTestId ? { sourceTestId: resolvedSourceTestId } : {}),
      },
      create: {
        userId,
        word: normalizedWord,
        meaning: dto.meaning ?? null,
        partOfSpeech: dto.partOfSpeech ?? null,
        contextSentence: dto.contextSentence ?? null,
        sourceTestId: resolvedSourceTestId,
        masteryLevel: 0,
        nextReviewAt: new Date(),
      },
    });

    return this.serializeItem(item);
  }

  async updateWord(
    userId: string,
    id: string,
    dto: {
      meaning?: string | null;
      partOfSpeech?: string | null;
      contextSentence?: string | null;
    },
  ) {
    const existing = await this.prisma.vocabularyItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Vocabulary item not found');
    if (existing.userId !== userId) throw new ForbiddenException('Not owner of vocabulary item');

    const updated = await this.prisma.vocabularyItem.update({
      where: { id },
      data: dto,
    });
    return this.serializeItem(updated);
  }

  async reviewWord(
    userId: string,
    id: string,
    rating: 'again' | 'hard' | 'good' | 'easy',
  ) {
    const existing = await this.prisma.vocabularyItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Vocabulary item not found');
    if (existing.userId !== userId) throw new ForbiddenException('Not owner of vocabulary item');

    let nextLevel = existing.masteryLevel;
    if (rating === 'again') nextLevel = 0;
    else if (rating === 'hard') nextLevel = Math.max(0, existing.masteryLevel);
    else if (rating === 'good') nextLevel = Math.min(5, existing.masteryLevel + 1);
    else if (rating === 'easy') nextLevel = Math.min(5, existing.masteryLevel + 2);

    const intervalMs = SRS_INTERVALS_MS[nextLevel] ?? SRS_INTERVALS_MS[5]!;
    const nextReviewAt = new Date(Date.now() + intervalMs);

    const updated = await this.prisma.vocabularyItem.update({
      where: { id },
      data: {
        masteryLevel: nextLevel,
        nextReviewAt,
      },
    });

    return this.serializeItem(updated);
  }

  async deleteWord(userId: string, id: string) {
    const existing = await this.prisma.vocabularyItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Vocabulary item not found');
    if (existing.userId !== userId) throw new ForbiddenException('Not owner of vocabulary item');

    await this.prisma.vocabularyItem.delete({ where: { id } });
    return { deleted: true, id };
  }
}

export function createVocabularyModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  const service = new VocabularyService(prisma);

  return new Elysia({ name: 'vocabulary-controller', prefix: '/api/vocabulary' })
    .use(guards.authGuard)
    .get(
      '/',
      async ({ user, query }) => {
        const result = await service.listVocabulary(user.id, query);
        return { success: true, data: result };
      },
      {
        auth: true,
        query: z.object({
          search: z.string().optional(),
          dueOnly: booleanString().optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        }),
        detail: {
          tags: ['Vocabulary'],
          summary: 'List Personal Word Vault items with due flashcard counts',
        },
      },
    )
    .get(
      '/due',
      async ({ user, query }) => {
        const result = await service.listVocabulary(user.id, {
          dueOnly: true,
          limit: query.limit ?? 20,
        });
        return { success: true, data: result };
      },
      {
        auth: true,
        query: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(20),
        }),
        detail: {
          tags: ['Vocabulary'],
          summary: 'Fetch due Spaced Repetition flashcards',
        },
      },
    )
    .post(
      '/',
      async ({ user, body, set }) => {
        const created = await service.upsertWord(user.id, body);
        set.status = 201;
        return { success: true, data: created };
      },
      {
        auth: true,
        body: z.object({
          word: z.string().min(1).max(120),
          meaning: z.string().max(500).nullable().optional(),
          partOfSpeech: z.string().max(60).nullable().optional(),
          contextSentence: z.string().max(1000).nullable().optional(),
          sourceTestId: z.string().nullable().optional(),
        }),
        detail: {
          tags: ['Vocabulary'],
          summary: 'Save or update a word in Personal Word Vault',
        },
      },
    )
    .patch(
      '/:id',
      async ({ user, params, body }) => {
        const updated = await service.updateWord(user.id, params.id, body);
        return { success: true, data: updated };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        body: z.object({
          meaning: z.string().max(500).nullable().optional(),
          partOfSpeech: z.string().max(60).nullable().optional(),
          contextSentence: z.string().max(1000).nullable().optional(),
        }),
        detail: {
          tags: ['Vocabulary'],
          summary: 'Update vocabulary item notes or definition',
        },
      },
    )
    .post(
      '/:id/review',
      async ({ user, params, body }) => {
        const reviewed = await service.reviewWord(user.id, params.id, body.rating);
        return { success: true, data: reviewed };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        body: z.object({
          rating: z.enum(['again', 'hard', 'good', 'easy']),
        }),
        detail: {
          tags: ['Vocabulary'],
          summary: 'Submit Spaced Repetition flashcard rating (again/hard/good/easy)',
        },
      },
    )
    .delete(
      '/:id',
      async ({ user, params }) => {
        const deleted = await service.deleteWord(user.id, params.id);
        return { success: true, data: deleted };
      },
      {
        auth: true,
        params: z.object({ id: z.string() }),
        detail: {
          tags: ['Vocabulary'],
          summary: 'Remove a word from Personal Word Vault',
        },
      },
    );
}
