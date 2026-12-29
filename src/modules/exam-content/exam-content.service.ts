import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { IeltsSkill } from '../../generated/prisma/client';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  NotImplementedException,
} from '../../common/exceptions/http.exception';
import { audioType, type IStorageProvider } from '../../common/storage/storage.service';
import type { AiProviders } from '../../lib/ai/ai-providers';
import type { TestsService } from '../tests/tests.service';
import type { AttachAudioDto } from './dto/exam-content.dto';
import { toScript } from './listening/listening.content';
import { SKILL_CONTENT } from './registry';

export type ImportAction = 'created' | 'unchanged' | 'replaced' | 'different';

/** One shape for a file and a database row: no empty lists, and "x" is the same answer as ["x"]. */
const canonical = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (Array.isArray(v) && v.length === 0) return undefined;
      return key === 'answer' ? [v].flat() : v;
    }),
  );

/** Settings of the import itself, which the stored paper does not repeat. */
const SETTINGS = ['ieltsModuleOverride', 'difficulty', 'isPremium', 'isPublished', 'validateEvidence'];

export class ExamContentService {
  constructor(
    private readonly tests: TestsService,
    private readonly ai: Pick<AiProviders, 'synthesize'>,
    private readonly storage: IStorageProvider,
  ) {}

  /** JSON Schema of a content file, for editors and for tools that write papers. */
  getSchema(skill: IeltsSkill) {
    return z.toJSONSchema(SKILL_CONTENT[skill].schema, { io: 'input', unrepresentable: 'any' });
  }

  async getPaper(skill: IeltsSkill, slug: string) {
    const test = await this.tests.findTestByIdOrSlug(slug, false);
    if (!test || test.skill !== skill) throw new NotFoundException(`${skill} test "${slug}" not found`);
    return SKILL_CONTENT[skill].fromTest(test, false);
  }

  /** Checks a file without saving it. Throws when it cannot be used. */
  validate(skill: IeltsSkill, input: unknown) {
    const definition = SKILL_CONTENT[skill];
    const parsed = definition.schema.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException(`This is not a valid ${skill} paper`, {
        errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      });
    const test = definition.toTest(parsed.data);
    return { content: parsed.data, test, warnings: definition.review(parsed.data) };
  }

  /**
   * Saves a paper. Replacing one deletes its questions, and with them the answers people gave, so
   * a paper that differs is only reported unless `replace` is set.
   */
  async import(skill: IeltsSkill, input: unknown, replace = false) {
    const { content, test, warnings } = this.validate(skill, input);
    const existing = await this.tests.findTestByIdOrSlug(test.slug, true);
    if (existing && existing.skill !== skill)
      throw new ConflictException(`"${test.slug}" is already the id of a ${existing.skill} test`);
    const done = (action: ImportAction) => ({ action, slug: test.slug, warnings });
    if (!existing) {
      await this.tests.createFullTest(test);
      return done('created');
    }
    if (this.isSame(skill, existing, content)) return done('unchanged');
    if (!replace) return done('different');
    await this.tests.replaceFullTest(existing.id, test);
    return done('replaced');
  }

  private isSame(skill: IeltsSkill, existing: Parameters<(typeof SKILL_CONTENT)[IeltsSkill]['fromTest']>[0], content: unknown) {
    const { schema, fromTest } = SKILL_CONTENT[skill];
    const file = Object.fromEntries(Object.entries(content as object).filter(([key]) => !SETTINGS.includes(key)));
    let stored: unknown;
    try {
      stored = fromTest(existing, true);
    } catch (error) {
      if (error instanceof ConflictException) return false; // saved in an older format
      throw error;
    }
    // Parsing drops what the database adds, such as question ids
    const parsed = schema.safeParse(stored);
    return parsed.success && isDeepStrictEqual(canonical({ ...(parsed.data as object), id: existing.slug }), canonical({ ...file, id: existing.slug }));
  }

  /** Where an admin's browser or script sends the recording of one part, straight to the bucket. */
  async createAudioUploadUrl(slug: string, partId: string, contentType: string) {
    const { keyPrefix } = await this.findListeningPart(slug, partId);
    const objectKey = `${keyPrefix}${crypto.randomUUID()}.${audioType(contentType).extension}`;
    return this.storage.createPresignedUpload(objectKey, contentType);
  }

  /** Points a part at its uploaded recording, whose length becomes the time allowed for the part. */
  async attachAudio(slug: string, partId: string, { objectKey, durationSeconds }: AttachAudioDto) {
    const { test, section, keyPrefix } = await this.findListeningPart(slug, partId);
    if (!objectKey.startsWith(keyPrefix) || objectKey.includes('..'))
      throw new BadRequestException('objectKey was not issued for this part');
    const object = await this.storage.findObject(objectKey);
    if (!object?.size || !object.contentType.startsWith('audio/'))
      throw new BadRequestException('No audio file at objectKey. Upload it first', undefined, 'AUDIO_NOT_UPLOADED');
    const audioUrl = this.storage.createPresignedUpload(objectKey, object.contentType).publicUrl;
    const testDurationSeconds = await this.tests.setSectionAudio(section.id, audioUrl, durationSeconds);
    return { slug: test.slug, partId, audioUrl, durationSeconds, testDurationSeconds };
  }

  private async findListeningPart(slug: string, partId: string) {
    if (!this.storage.isConfigured)
      throw new NotImplementedException('Object storage is not configured. Set STORAGE_* in .env', undefined, 'STORAGE_NOT_CONFIGURED');
    const test = await this.tests.findTestByIdOrSlug(slug, true);
    if (!test || test.skill !== 'listening') throw new NotFoundException(`listening test "${slug}" not found`);
    const section = test.sections.find((s) => s.partKey === partId);
    if (!section) throw new NotFoundException(`"${test.slug}" has no part "${partId}"`);
    return { test, section, keyPrefix: `listening/${test.slug}/${partId}-` };
  }

  /** Records the parts of a Listening test that have no audio yet. */
  async createAudio(slug: string) {
    const test = await this.tests.findTestByIdOrSlug(slug, true);
    if (!test || test.skill !== 'listening') throw new NotFoundException(`listening test "${slug}" not found`);
    const parts = [];
    for (const section of test.sections.filter((s) => !s.audioUrl && s.transcript)) {
      const { audioUrl, durationSeconds } = await this.ai.synthesize({ script: toScript(section.transcript!) });
      await this.tests.setSectionAudio(section.id, audioUrl);
      parts.push({ part: section.sectionNumber, audioUrl, durationSeconds });
    }
    return { slug: test.slug, parts };
  }
}
