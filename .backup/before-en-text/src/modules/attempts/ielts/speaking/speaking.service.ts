import type { RequestActor } from '../../../../common/guards/auth.guard';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  NotImplementedException,
} from '../../../../common/exceptions/http.exception';
import { audioType, type IStorageProvider } from '../../../../common/storage/storage.service';
import { assertOwner } from '../../../../common/utils/owner.util';
import { lockAttempt } from '../../../../common/utils/task-grading.util';
import type { PrismaService } from '../../../../database/prisma.service';
import type { ExamContentService } from '../../../exam-content/exam-content.service';
import { speakingQuestions } from '../../../exam-content/speaking/speaking.content';
import type { AttemptsService } from '../shared/attempts.service';
import { attemptWithDetailsInclude } from '../shared/attempt.types';
import { IeltsAttemptsService } from '../shared/ielts-attempts.service';
import { selectedPartsOf } from '../shared/sections';
import type { SpeakingRecordingDto } from './speaking.dto';

export class SpeakingService extends IeltsAttemptsService {
  constructor(
    prisma: PrismaService,
    attempts: AttemptsService,
    content: ExamContentService,
    private readonly recordings: IStorageProvider,
  ) {
    super(prisma, attempts, content, 'speaking');
  }

  recordingStatus() {
    return { uploads: this.recordings.isConfigured };
  }

  /** Saves the answer to one question. Sending it again replaces the earlier recording. */
  async saveRecording(actor: RequestActor, attemptId: string, dto: SpeakingRecordingDto) {
    this.assertStorage();
    // Guests have no account to come back to, and would fill the bucket anonymously
    if (actor.type !== 'user')
      throw new ForbiddenException('Sign in to save recordings', undefined, 'SIGN_IN_REQUIRED');
    const attempt = await this.findOwned(actor, attemptId);
    if (attempt.status !== 'in_progress')
      throw new BadRequestException('This attempt has already been submitted');

    const section = selectedPartsOf(attempt)
      .map((i) => attempt.test.sections[i])
      .find((s) => s?.id === dto.sectionId);
    if (!section) throw new BadRequestException('This part is not in the attempt');
    const prompt = speakingQuestions(section.sectionNumber, section.content, attempt.test.slug)[dto.questionIndex];
    if (prompt === undefined) throw new BadRequestException('This part has no such question');

    // The multipart parser names an audio-only .webm or .mp4 file as video
    const { mime, extension } = audioType(dto.file.type.replace(/^video\/(webm|mp4)/, 'audio/$1'));
    const objectKey = `speaking/${actor.userId}/${attempt.id}/${section.sectionNumber}-${dto.questionIndex}-${crypto.randomUUID()}.${extension}`;
    await this.recordings.putObject(objectKey, dto.file, mime);

    const where = { attemptId: attempt.id, sectionId: section.id, questionIndex: dto.questionIndex };
    let replaced: string | undefined;
    try {
      replaced = await this.prisma.$transaction(async (tx) => {
        await lockAttempt(tx, attempt.id);
        const { status } = await tx.testAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
          select: { status: true },
        });
        if (status !== 'in_progress') throw new BadRequestException('This attempt has already been submitted');
        const key = { attemptId_sectionId_questionIndex: where };
        const earlier = await tx.speakingResponse.findUnique({ where: key, select: { objectKey: true } });
        const data = { prompt, objectKey, durationSeconds: dto.durationSeconds };
        await tx.speakingResponse.upsert({ where: key, create: { ...where, ...data }, update: data });
        await tx.testAttempt.update({
          where: { id: attempt.id },
          data: { answeredCount: await tx.speakingResponse.count({ where: { attemptId: attempt.id } }) },
        });
        return earlier?.objectKey;
      });
    } catch (error) {
      await this.discard([objectKey]);
      throw error;
    }
    if (replaced) await this.discard([replaced]);
    return { sectionId: section.id, questionIndex: dto.questionIndex, durationSeconds: dto.durationSeconds };
  }

  /** The recordings of an attempt with links that play them for an hour. */
  async listRecordings(actor: RequestActor, attemptId: string) {
    this.assertStorage();
    await this.findOwned(actor, attemptId);
    const rows = await this.prisma.speakingResponse.findMany({
      where: { attemptId },
      include: { section: { select: { sectionNumber: true } } },
      orderBy: [{ section: { sectionNumber: 'asc' } }, { questionIndex: 'asc' }],
    });
    return rows.map((row) => ({
      sectionNumber: row.section.sectionNumber,
      questionIndex: row.questionIndex,
      prompt: row.prompt,
      durationSeconds: row.durationSeconds,
      url: this.recordings.createPresignedDownload(row.objectKey),
    }));
  }

  /** Removing an attempt from history also removes the voice recorded in it. */
  override async remove(actor: RequestActor, id: string) {
    const result = await super.remove(actor, id);
    const rows = await this.prisma.speakingResponse.findMany({ where: { attemptId: id }, select: { objectKey: true } });
    if (rows.length && this.recordings.isConfigured) {
      await this.discard(rows.map((row) => row.objectKey));
      await this.prisma.speakingResponse.deleteMany({ where: { attemptId: id } });
    }
    return result;
  }

  private assertStorage() {
    if (!this.recordings.isConfigured)
      throw new NotImplementedException(
        'Saving recordings is not set up. Set STORAGE_PRIVATE_BUCKET in .env',
        undefined,
        'STORAGE_NOT_CONFIGURED',
      );
  }

  private async findOwned(actor: RequestActor, id: string) {
    const attempt = await this.prisma.testAttempt.findFirst({
      where: { id, skill: 'speaking', deletedAt: null },
      include: attemptWithDetailsInclude,
    });
    if (!attempt) throw new NotFoundException('Test attempt not found');
    assertOwner(attempt, actor);
    return attempt;
  }

  /** A file left behind must not fail the request; the bucket's lifecycle rule removes it later. */
  private async discard(keys: string[]) {
    await Promise.all(
      keys.map((key) =>
        this.recordings.deleteObject(key).catch((error) => console.error(`[speaking] could not delete ${key}`, error)),
      ),
    );
  }
}
