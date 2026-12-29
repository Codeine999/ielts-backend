import type { IeltsSkill } from '../../../../generated/prisma/client';
import type { PrismaService } from '../../../../database/prisma.service';
import type { RequestActor } from '../../../../common/guards/auth.guard';
import { ConflictException, NotFoundException } from '../../../../common/exceptions/http.exception';
import { isUuid } from '../../../../common/utils/uuid.util';
import type { ExamContentService } from '../../../exam-content/exam-content.service';
import type { AttemptsService } from './attempts.service';
import type {
  ListAttemptsQuery,
  SaveAttemptProgressDto,
  StartAttemptDto,
  SubmitAttemptDto,
} from './attempts.dto';

export type AttemptDetail = Awaited<ReturnType<AttemptsService['getAttempt']>>;

/**
 * Attempts of one IELTS skill. The clock, quotas and grading stay in `AttemptsService`; this keeps
 * each skill's URL to its own tests and attempts. A skill overrides what it does differently.
 */
export abstract class IeltsAttemptsService {
  constructor(
    protected readonly prisma: PrismaService,
    private readonly attempts: AttemptsService,
    private readonly content: ExamContentService,
    readonly skill: IeltsSkill,
  ) {}

  /** Adds one paper of this skill. Its format and checks are the ones in `modules/exam-content`. */
  async createPaper(paper: unknown, replace = false) {
    const result = await this.content.import(this.skill, paper, replace);
    if (result.action === 'different')
      throw new ConflictException(`"${result.slug}" already exists with other content`, result, 'PAPER_EXISTS');
    return { skill: this.skill, ...result };
  }

  /** What this skill adds to an attempt before it is sent out. */
  protected async present(attempt: AttemptDetail): Promise<AttemptDetail> {
    return attempt;
  }

  async start(actor: RequestActor, dto: StartAttemptDto, clientIp: string) {
    // Checked first, so a wrong test neither creates an attempt nor uses up a guest's free one.
    await this.assertTest(dto.testId);

    const attempt = await this.attempts.startAttempt(actor, dto, clientIp);
    // A repeated `id` returns the attempt made with it, which may be of another skill.
    if (attempt.skill !== this.skill) throw new NotFoundException('Test attempt not found');
    return this.present(attempt);
  }

  list(actor: RequestActor, query: Omit<ListAttemptsQuery, 'skill'>) {
    return this.attempts.listAttempts(actor, { ...query, skill: this.skill });
  }

  async get(actor: RequestActor, id: string) {
    await this.assertSkill(id);
    return this.present(await this.attempts.getAttempt(actor, id));
  }

  async save(actor: RequestActor, id: string, dto: SaveAttemptProgressDto) {
    await this.assertSkill(id);
    return this.present(await this.attempts.saveProgress(actor, id, dto));
  }

  async setPaused(actor: RequestActor, id: string, paused: boolean) {
    await this.assertSkill(id);
    return this.attempts.setPaused(actor, id, paused);
  }

  async submit(actor: RequestActor, id: string, dto?: SubmitAttemptDto) {
    await this.assertSkill(id);
    return this.present(await this.attempts.submitAttempt(actor, id, dto));
  }

  /** For a paper done without a server-side clock: the time spent is the one the client reports. */
  async submitNew(actor: RequestActor, dto: StartAttemptDto & NonNullable<SubmitAttemptDto>, clientIp: string) {
    // Both checked first, so nothing of another skill is created or handed in.
    await this.assertTest(dto.testId);
    if (dto.id) await this.assertSkill(dto.id);
    return this.present(await this.attempts.directSubmitTest(actor, dto.testId, clientIp, dto));
  }

  async remove(actor: RequestActor, id: string) {
    await this.assertSkill(id);
    return this.attempts.deleteAttempt(actor, id);
  }

  private async assertTest(testId: string) {
    const key = testId.replace(/\.json$/i, '');
    const test = await this.prisma.test.findFirst({
      where: { ...(isUuid(key) ? { id: key } : { slug: key }), isPublished: true, skill: this.skill },
      select: { id: true },
    });
    if (!test) throw new NotFoundException(`Published ${this.skill} test "${testId}" not found`);
  }

  private async assertSkill(id: string) {
    const found = await this.prisma.testAttempt.findUnique({ where: { id }, select: { skill: true } });
    if (found && found.skill !== this.skill) throw new NotFoundException('Test attempt not found');
  }
}
