import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { isUuid } from '../../common/utils/uuid.util';
import { NotFoundException } from '../../common/exceptions/http.exception';
import type {
  AdminListTestsQuery,
  CreateTestDto,
  ImportIeltsWebReadingDto,
  ListTestsQuery,
  PatchTestMetadataDto,
  UpdateTestDto,
} from './dto/tests.dto';
import {
  convertIeltsWebReadingToCreateDto,
  normalizeCreateSections,
  serializeToIeltsWebReadingFormat,
} from './tests.mapper';
import { fullTestInclude, type FullTestGraph } from './tests.query';

export class TestsService {
  constructor(private readonly prisma: PrismaService) {}

  async findTestByIdOrSlug(idOrSlug: string, includeUnpublished = false): Promise<FullTestGraph | null> {
    const cleanKey = idOrSlug.replace(/\.json$/i, '');
    const where: Prisma.TestWhereInput = isUuid(cleanKey)
      ? { id: cleanKey, ...(includeUnpublished ? {} : { isPublished: true }) }
      : { slug: cleanKey, ...(includeUnpublished ? {} : { isPublished: true }) };

    return this.prisma.test.findFirst({
      where,
      include: fullTestInclude,
    });
  }

  private async listTests(params: {
    where: Prisma.TestWhereInput;
    skip: number;
    take: number;
    userId?: string;
  }) {
    const [items, total] = await Promise.all([
      this.prisma.test.findMany({
        where: params.where,
        skip: params.skip,
        take: params.take,
        orderBy: [{ createdAt: 'desc' }, { slug: 'asc' }],
        include: {
          sections: {
            orderBy: { sectionNumber: 'asc' },
            select: {
              id: true,
              sectionNumber: true,
              partKey: true,
              title: true,
              subtitle: true,
              intro: true,
              durationSeconds: true,
              passages: {
                orderBy: { passageOrder: 'asc' },
                select: { title: true },
              },
              questions: {
                select: { id: true, questionType: true },
              },
            },
          },
          ...(params.userId
            ? {
                bookmarks: {
                  where: { userId: params.userId },
                  select: { userId: true },
                },
              }
            : {}),
        },
      }),
      this.prisma.test.count({ where: params.where }),
    ]);

    return { items, total };
  }

  async createFullTest(dto: CreateTestDto): Promise<FullTestGraph> {
    const { totalQuestions, questionTypes, normalizedSections } =
      normalizeCreateSections(dto);

    return this.prisma.$transaction(async (tx) => {
      const createdTest = await tx.test.create({
        data: {
          slug: dto.slug,
          title: dto.title,
          description: dto.description ?? null,
          skill: dto.skill,
          module: dto.module,
          moduleLabel:
            dto.moduleLabel ??
            (dto.module === 'general_training'
              ? 'General Training'
              : dto.module === 'academic'
                ? 'Academic'
                : 'General & Academic'),
          format: dto.format,
          difficulty: dto.difficulty ?? 'medium',
          durationSeconds: dto.durationSeconds,
          totalQuestions,
          questionTypes,
          isPremium: dto.isPremium ?? false,
          isPublished: dto.isPublished ?? false,
        },
      });

      for (const sec of normalizedSections) {
        const createdSec = await tx.testSection.create({
          data: {
            testId: createdTest.id,
            sectionNumber: sec.sectionNumber,
            partKey: sec.partKey,
            title: sec.title,
            subtitle: sec.subtitle,
            intro: sec.intro,
            durationSeconds: sec.durationSeconds,
            audioUrl: sec.audioUrl,
            transcript: sec.transcript,
            answerKey: sec.answerKey,
            content: sec.content,
          },
        });

        for (const p of sec.passages) {
          await tx.sectionPassage.create({
            data: {
              sectionId: createdSec.id,
              passageOrder: p.passageOrder,
              title: p.title,
              note: p.note,
              paragraphs: p.paragraphs,
            },
          });
        }

        for (const grp of sec.groups) {
          const createdGrp = await tx.questionGroup.create({
            data: {
              sectionId: createdSec.id,
              groupOrder: grp.groupOrder,
              kind: grp.kind,
              title: grp.title,
              instruction: grp.instruction,
              list: grp.list,
              options: grp.options,
              choices: grp.choices,
              tech: grp.tech,
            },
          });

          for (const q of grp.questions) {
            await tx.question.create({
              data: {
                sectionId: createdSec.id,
                groupId: createdGrp.id,
                questionNumber: q.questionNumber,
                questionType: q.questionType,
                prompt: q.prompt,
                options: q.options,
                metadata: q.metadata,
                answerKey: q.answerKey,
                teach: q.teach,
                explanation: q.explanation,
              },
            });
          }
        }

        for (const q of sec.standaloneQuestions) {
          await tx.question.create({
            data: {
              sectionId: createdSec.id,
              questionNumber: q.questionNumber,
              questionType: q.questionType,
              prompt: q.prompt,
              options: q.options,
              metadata: q.metadata,
              answerKey: q.answerKey,
              teach: q.teach,
              explanation: q.explanation,
            },
          });
        }
      }

      const full = await tx.test.findUniqueOrThrow({
        where: { id: createdTest.id },
        include: fullTestInclude,
      });
      return full;
    });
  }

  async replaceFullTest(testId: string, dto: CreateTestDto): Promise<FullTestGraph> {
    const { totalQuestions, questionTypes, normalizedSections } =
      normalizeCreateSections(dto);

    return this.prisma.$transaction(async (tx) => {
      // Delete existing child sections (cascades passages, groups, questions)
      await tx.testSection.deleteMany({
        where: { testId },
      });

      await tx.test.update({
        where: { id: testId },
        data: {
          slug: dto.slug,
          title: dto.title,
          description: dto.description ?? null,
          skill: dto.skill,
          module: dto.module,
          moduleLabel:
            dto.moduleLabel ??
            (dto.module === 'general_training'
              ? 'General Training'
              : dto.module === 'academic'
                ? 'Academic'
                : 'General & Academic'),
          format: dto.format,
          difficulty: dto.difficulty ?? 'medium',
          durationSeconds: dto.durationSeconds,
          totalQuestions,
          questionTypes,
          isPremium: dto.isPremium ?? false,
          isPublished: dto.isPublished ?? false,
        },
      });

      for (const sec of normalizedSections) {
        const createdSec = await tx.testSection.create({
          data: {
            testId,
            sectionNumber: sec.sectionNumber,
            partKey: sec.partKey,
            title: sec.title,
            subtitle: sec.subtitle,
            intro: sec.intro,
            durationSeconds: sec.durationSeconds,
            audioUrl: sec.audioUrl,
            transcript: sec.transcript,
            answerKey: sec.answerKey,
            content: sec.content,
          },
        });

        for (const p of sec.passages) {
          await tx.sectionPassage.create({
            data: {
              sectionId: createdSec.id,
              passageOrder: p.passageOrder,
              title: p.title,
              note: p.note,
              paragraphs: p.paragraphs,
            },
          });
        }

        for (const grp of sec.groups) {
          const createdGrp = await tx.questionGroup.create({
            data: {
              sectionId: createdSec.id,
              groupOrder: grp.groupOrder,
              kind: grp.kind,
              title: grp.title,
              instruction: grp.instruction,
              list: grp.list,
              options: grp.options,
              choices: grp.choices,
              tech: grp.tech,
            },
          });

          for (const q of grp.questions) {
            await tx.question.create({
              data: {
                sectionId: createdSec.id,
                groupId: createdGrp.id,
                questionNumber: q.questionNumber,
                questionType: q.questionType,
                prompt: q.prompt,
                options: q.options,
                metadata: q.metadata,
                answerKey: q.answerKey,
                teach: q.teach,
                explanation: q.explanation,
              },
            });
          }
        }

        for (const q of sec.standaloneQuestions) {
          await tx.question.create({
            data: {
              sectionId: createdSec.id,
              questionNumber: q.questionNumber,
              questionType: q.questionType,
              prompt: q.prompt,
              options: q.options,
              metadata: q.metadata,
              answerKey: q.answerKey,
              teach: q.teach,
              explanation: q.explanation,
            },
          });
        }
      }

      return tx.test.findUniqueOrThrow({
        where: { id: testId },
        include: fullTestInclude,
      });
    });
  }

  /**
   * With `durationSeconds` the recording sets the clock of its part, and of the whole test once
   * every part has one. Returns the length of the test.
   */
  async setSectionAudio(sectionId: string, audioUrl: string, durationSeconds?: number) {
    return this.prisma.$transaction(async (tx) => {
      const { testId } = await tx.testSection.update({ where: { id: sectionId }, data: { audioUrl, durationSeconds } });
      const sections = await tx.testSection.findMany({ where: { testId } });
      const test = await tx.test.findUniqueOrThrow({ where: { id: testId } });
      if (durationSeconds === undefined || !sections.every((s) => s.audioUrl && s.durationSeconds))
        return test.durationSeconds;
      const total = sections.reduce((sum, s) => sum + s.durationSeconds!, 0);
      await tx.test.update({ where: { id: testId }, data: { durationSeconds: total } });
      return total;
    });
  }

  /**
   * Sanitizes a full test graph for students/guests BEFORE submission so
   * `answerKey`, `teach`, `explanation`, and `transcript` are never leaked!
   */
  public serializePublicTestGraph(test: FullTestGraph) {
    return {
      id: test.id,
      slug: test.slug,
      title: test.title,
      description: test.description,
      skill: test.skill,
      module: test.module,
      moduleLabel: test.moduleLabel,
      format: test.format,
      difficulty: test.difficulty,
      durationSeconds: test.durationSeconds,
      minutes: Math.round(test.durationSeconds / 60),
      totalQuestions: test.totalQuestions,
      questionTypes: test.questionTypes,
      isPremium: test.isPremium,
      isPublished: test.isPublished,
      createdAt: test.createdAt.toISOString(),
      sections: test.sections.map((sec) => {
        const rawAnswerKey = (sec.answerKey ?? {}) as Record<string, unknown>;
        return {
          id: sec.id,
          sectionNumber: sec.sectionNumber,
          partKey: sec.partKey,
          title: sec.title,
          subtitle: sec.subtitle,
          intro: sec.intro,
          durationSeconds: sec.durationSeconds,
          audioUrl: sec.audioUrl,
          content: sec.content,
          writingRequirements:
            test.skill === 'writing'
              ? {
                  minWords: typeof rawAnswerKey.minWords === 'number' ? rawAnswerKey.minWords : sec.sectionNumber === 1 ? 150 : 250,
                  taskType: rawAnswerKey.taskType ?? `Task ${sec.sectionNumber}`,
                }
              : undefined,
          passages: sec.passages.map((p) => ({
            id: p.id,
            passageOrder: p.passageOrder,
            title: p.title,
            note: p.note,
            paragraphs: p.paragraphs,
          })),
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
          questions: sec.questions.map((q) => ({
            id: q.id,
            groupId: q.groupId,
            questionNumber: q.questionNumber,
            questionType: q.questionType,
            prompt: q.prompt,
            options: q.options,
            metadata: q.metadata,
          })),
        };
      }),
    };
  }

  /**
   * Serializes a full test graph WITH full answerKey, teach, explanation,
   * transcript, and Writing sample answers (for Admin CRUD & internal grading).
   */
  public serializeAdminTestGraph(test: FullTestGraph) {
    return {
      ...test,
      minutes: Math.round(test.durationSeconds / 60),
      createdAt: test.createdAt.toISOString(),
      updatedAt: test.updatedAt.toISOString(),
    };
  }

  async listPublishedTests(query: ListTestsQuery, userId?: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.TestWhereInput = {
      isPublished: true,
    };

    if (query.skill) where.skill = query.skill;
    if (query.module) {
      if (query.exactModule || query.module === 'both') {
        where.module = query.module;
      } else {
        where.module = { in: [query.module, 'both'] };
      }
    }
    if (query.format) where.format = query.format;
    if (query.difficulty) where.difficulty = query.difficulty;
    if (query.isPremium !== undefined) where.isPremium = query.isPremium;
    if (query.questionType) where.questionTypes = { has: query.questionType };
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { slug: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }

    const { items, total } = await this.listTests({
      where,
      skip,
      take: limit,
      userId,
    });

    return {
      items: items.map((t) => ({
        id: t.id,
        slug: t.slug,
        title: t.title,
        description: t.description,
        skill: t.skill,
        module: t.module,
        moduleLabel: t.moduleLabel,
        format: t.format,
        difficulty: t.difficulty,
        durationSeconds: t.durationSeconds,
        minutes: Math.round(t.durationSeconds / 60),
        totalQuestions: t.totalQuestions,
        questionTypes: t.questionTypes,
        isPremium: t.isPremium,
        isBookmarked: Array.isArray((t as { bookmarks?: unknown[] }).bookmarks)
          ? ((t as { bookmarks?: unknown[] }).bookmarks?.length ?? 0) > 0
          : false,
        createdAt: t.createdAt.toISOString(),
        sections: t.sections.map((s) => ({
          id: s.id,
          sectionNumber: s.sectionNumber,
          partKey: s.partKey,
          title: s.title,
          subtitle: s.subtitle,
          topic: s.intro?.includes(' — ')
            ? s.intro.split(' — ')[0]
            : (s.passages[0]?.title.replace(/^Text \w+ · /, '') ?? s.title),
          durationSeconds: s.durationSeconds,
          questionCount: s.questions.length,
          types: Array.from(new Set(s.questions.map((q) => q.questionType))),
        })),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getIeltsWebReadingIndex(skill: 'reading' | 'listening' = 'reading') {
    const tests = await this.prisma.test.findMany({
      where: { isPublished: true, skill },
      // Full-length papers first, then shorter samples and single passages.
      orderBy: [{ totalQuestions: 'desc' }, { slug: 'asc' }],
      include: fullTestInclude,
    });
    return tests.map((t) => ({
      id: t.slug,
      testUuid: t.id,
      kind: t.format === 'full_test' ? ('full' as const) : ('passage' as const),
      title: t.title,
      module:
        t.moduleLabel ??
        (t.module === 'general_training' ? 'General Training' : 'Academic'),
      ieltsModule: t.module,
      minutes: Math.max(1, Math.round(t.durationSeconds / 60)),
      questionCount: t.totalQuestions,
      ...(skill === 'listening'
        ? { durationSeconds: t.durationSeconds, hasAudio: t.sections.every((s) => s.audioUrl) }
        : {}),
      parts: t.sections.map((sec) => ({
        title: sec.title,
        topic: sec.intro?.includes(' — ')
          ? sec.intro.split(' — ')[0]
          : (sec.passages[0]?.title.replace(/^Text \w+ · /, '') ?? sec.title),
        questionCount: sec.questions.length,
        types: Array.from(new Set(sec.questions.map((q) => q.questionType))),
      })),
    }));
  }

  async getPublicTestByIdOrSlug(idOrSlug: string) {
    const test = await this.findTestByIdOrSlug(idOrSlug, false);
    if (!test) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    return this.serializePublicTestGraph(test);
  }

  async getReadingFormatByIdOrSlug(idOrSlug: string, includeAnswers = false, isAdmin = false) {
    const test = await this.findTestByIdOrSlug(idOrSlug, isAdmin);
    if (!test) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    return serializeToIeltsWebReadingFormat(test, includeAnswers && isAdmin);
  }

  // ==========================================================================
  // BOOKMARKS
  // ==========================================================================

  async bookmarkTest(userId: string, idOrSlug: string) {
    const test = await this.findTestByIdOrSlug(idOrSlug, false);
    if (!test) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    await this.prisma.testBookmark.upsert({
      where: { userId_testId: { userId, testId: test.id } },
      update: {},
      create: { userId, testId: test.id },
    });
    return { bookmarked: true, testId: test.id, slug: test.slug };
  }

  async unbookmarkTest(userId: string, idOrSlug: string) {
    const test = await this.findTestByIdOrSlug(idOrSlug, true);
    if (!test) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    await this.prisma.testBookmark.deleteMany({ where: { userId, testId: test.id } });
    return { bookmarked: false, testId: test.id, slug: test.slug };
  }

  async listBookmarks(userId: string) {
    const bookmarks = await this.prisma.testBookmark.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { test: true },
    });
    return bookmarks.map((b) => ({
      bookmarkedAt: b.createdAt.toISOString(),
      test: {
        id: b.test.id,
        slug: b.test.slug,
        title: b.test.title,
        skill: b.test.skill,
        module: b.test.module,
        format: b.test.format,
        difficulty: b.test.difficulty,
        durationSeconds: b.test.durationSeconds,
        totalQuestions: b.test.totalQuestions,
        isPremium: b.test.isPremium,
      },
    }));
  }

  // ==========================================================================
  // ADMIN CRUD
  // ==========================================================================

  async adminListTests(query: AdminListTestsQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.TestWhereInput = {};
    if (query.skill) where.skill = query.skill;
    if (query.module) where.module = query.module;
    if (query.format) where.format = query.format;
    if (query.difficulty) where.difficulty = query.difficulty;
    if (query.isPublished !== undefined) where.isPublished = query.isPublished;
    if (query.isPremium !== undefined) where.isPremium = query.isPremium;
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { slug: { contains: term, mode: 'insensitive' } },
      ];
    }

    const { items, total } = await this.listTests({
      where,
      skip,
      take: limit,
    });

    return {
      items: items.map((t) => ({
        id: t.id,
        slug: t.slug,
        title: t.title,
        description: t.description,
        skill: t.skill,
        module: t.module,
        moduleLabel: t.moduleLabel,
        format: t.format,
        difficulty: t.difficulty,
        durationSeconds: t.durationSeconds,
        totalQuestions: t.totalQuestions,
        questionTypes: t.questionTypes,
        isPremium: t.isPremium,
        isPublished: t.isPublished,
        sectionCount: t.sections.length,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async adminGetTest(idOrSlug: string) {
    const test = await this.findTestByIdOrSlug(idOrSlug, true);
    if (!test) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    return this.serializeAdminTestGraph(test);
  }

  async adminCreateTest(dto: CreateTestDto) {
    const created = await this.createFullTest(dto);
    return this.serializeAdminTestGraph(created);
  }

  async adminImportIeltsWebReading(dto: ImportIeltsWebReadingDto) {
    const converted = convertIeltsWebReadingToCreateDto(dto);
    const existing = await this.findTestByIdOrSlug(converted.slug, true);
    if (existing) {
      const updated = await this.replaceFullTest(existing.id, converted);
      return { action: 'updated' as const, test: this.serializeAdminTestGraph(updated) };
    }
    const created = await this.createFullTest(converted);
    return { action: 'created' as const, test: this.serializeAdminTestGraph(created) };
  }

  async adminReplaceTest(idOrSlug: string, dto: UpdateTestDto) {
    const existing = await this.findTestByIdOrSlug(idOrSlug, true);
    if (!existing) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    const updated = await this.replaceFullTest(existing.id, dto);
    return this.serializeAdminTestGraph(updated);
  }

  async adminPatchTest(idOrSlug: string, dto: PatchTestMetadataDto) {
    const existing = await this.findTestByIdOrSlug(idOrSlug, true);
    if (!existing) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    const updated = await this.prisma.test.update({
      where: { id: existing.id },
      data: dto,
      include: fullTestInclude,
    });
    return this.serializeAdminTestGraph(updated);
  }

  async adminDeleteTest(idOrSlug: string) {
    const existing = await this.findTestByIdOrSlug(idOrSlug, true);
    if (!existing) {
      throw new NotFoundException(`Test "${idOrSlug}" not found`);
    }
    await this.prisma.test.delete({ where: { id: existing.id } });
    return { deleted: true, id: existing.id, slug: existing.slug };
  }
}
