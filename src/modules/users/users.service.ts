import type { IeltsModule, Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '../../common/exceptions/http.exception';
import { calculateOverallBand, roundToIeltsBand } from '../../common/utils/band-calculator.util';
import { describeLevel } from '../../common/utils/level.util';
import {
  diffUtcCalendarDays,
  formatStudyDateUtc,
  getStudyDateContext,
  isValidTimezone,
  parseStudyDateUtc,
} from '../../common/utils/timezone.util';
import { liveStreak, streakAfterVisit } from '../../common/utils/study-stats.util';
import type { ChangePasswordDto, UpdateProfileDto } from './dto/users.dto';

/** A function, so "subscription still active" is judged at the time of each query. */
const profileInclude = () =>
  ({
    profile: true,
    subscriptions: {
      where: { status: 'active', currentPeriodEnd: { gt: new Date() } },
      include: { plan: true },
      take: 1,
    },
    studyGoals: {
      where: { isActive: true },
      take: 1,
    },
    _count: {
      select: {
        attempts: { where: { deletedAt: null } },
        bookmarks: true,
        mistakes: true,
        vocabularyItems: true,
      },
    },
  }) satisfies Prisma.UserInclude;

type ProfileRecord = Prisma.UserGetPayload<{ include: ReturnType<typeof profileInclude> }>;

/** Best band of each skill, and the overall worked out from them each time it is asked for. */
function moduleScores(
  profile: NonNullable<ProfileRecord['profile']>,
  module: 'academic' | 'general',
) {
  const band = (value: Prisma.Decimal | null) => (value === null ? null : Number(value));
  const skills = {
    reading: band(profile[`${module}ReadingBand`]),
    listening: band(profile[`${module}ListeningBand`]),
    writing: band(profile[`${module}WritingBand`]),
    speaking: band(profile[`${module}SpeakingBand`]),
  };
  const { reading, listening, writing, speaking } = skills;
  const overall =
    reading === null || listening === null || writing === null || speaking === null
      ? null
      : calculateOverallBand({ reading, listening, writing, speaking });
  return { ...skills, overall };
}

export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private findProfile(userId: string, db: Prisma.TransactionClient = this.prisma) {
    return db.user.findUnique({ where: { id: userId }, include: profileInclude() });
  }

  private serializeProfileGraph(
    record: ProfileRecord,
  ) {
    const isPro = record.role === 'admin' || record.subscriptions.length > 0;
    const activeSub = record.subscriptions[0] ?? null;
    const activeGoal = record.studyGoals[0] ?? null;

    return {
      id: record.id,
      email: record.email,
      firstName: record.firstName,
      lastName: record.lastName,
      name: record.name,
      country: record.country,
      phone: record.phone,
      avatarUrl: record.avatarUrl,
      role: record.role,
      isPro,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      profile: record.profile
        ? {
            testModule: record.profile.testModule,
            targetBand:
              record.profile.targetBand !== null ? Number(record.profile.targetBand) : null,
            examDate: record.profile.examDate
              ? record.profile.examDate.toISOString().slice(0, 10)
              : null,
            timezone: record.profile.timezone,
            aiCreditsBalance: record.profile.aiCreditsBalance,
            streakFreezeCount: record.profile.streakFreezeCount,
            currentStreak: liveStreak(record.profile, getStudyDateContext(record.profile.timezone).today),
            longestStreak: record.profile.longestStreak,
            lastStudyDate: record.profile.lastStudyDate
              ? record.profile.lastStudyDate.toISOString().slice(0, 10)
              : null,
            totalStudySeconds: record.profile.totalStudySeconds,
          }
        : null,
      level: describeLevel(record.profile?.xpHundredths ?? 0),
      scores: record.profile
        ? { academic: moduleScores(record.profile, 'academic'), general: moduleScores(record.profile, 'general') }
        : null,
      subscription: activeSub
        ? {
            id: activeSub.id,
            status: activeSub.status,
            planCode: activeSub.plan.code,
            planName: activeSub.plan.name,
            currentPeriodEnd: activeSub.currentPeriodEnd.toISOString(),
            cancelAtPeriodEnd: activeSub.cancelAtPeriodEnd,
          }
        : null,
      activeGoal: activeGoal
        ? {
            id: activeGoal.id,
            testModule: activeGoal.testModule,
            targetOverallBand: Number(activeGoal.targetOverallBand),
            targetReadingBand:
              activeGoal.targetReadingBand !== null ? Number(activeGoal.targetReadingBand) : null,
            targetListeningBand:
              activeGoal.targetListeningBand !== null
                ? Number(activeGoal.targetListeningBand)
                : null,
            targetWritingBand:
              activeGoal.targetWritingBand !== null ? Number(activeGoal.targetWritingBand) : null,
            targetSpeakingBand:
              activeGoal.targetSpeakingBand !== null ? Number(activeGoal.targetSpeakingBand) : null,
            examDate: activeGoal.examDate
              ? activeGoal.examDate.toISOString().slice(0, 10)
              : null,
          }
        : null,
      counts: record._count,
    };
  }

  /** The numbers on the profile card. */
  async getStats(userId: string, timezone: string) {
    const [profile, goal] = await Promise.all([
      this.prisma.userProfile.findUnique({ where: { userId } }),
      this.prisma.studyGoal.findFirst({ where: { userId, isActive: true } }),
    ]);
    const { today } = getStudyDateContext(timezone);
    // The exam date if the learner gave one, otherwise the day their plan ends.
    const targetDate = goal?.examDate ?? goal?.endDate ?? null;
    const totalPracticeSeconds = profile?.totalStudySeconds ?? 0;

    return {
      /** The best run of days in a row so far, which a missed day does not take away. */
      streakDays: profile?.longestStreak ?? 0,
      currentStreakDays: profile ? liveStreak(profile, today) : 0,
      totalPracticeSeconds,
      totalPracticeHours: Math.round(totalPracticeSeconds / 360) / 10,
      targetDate: targetDate ? formatStudyDateUtc(targetDate) : null,
      daysLeft: targetDate ? Math.max(0, diffUtcCalendarDays(targetDate, today)) : null,
    };
  }

  /** Called when the learner opens the app. Any number of calls on one day count once. */
  async checkIn(userId: string, timezone: string) {
    const { today } = getStudyDateContext(timezone);
    await this.prisma.$transaction(async (tx) => {
      const profile = await tx.userProfile.upsert({ where: { userId }, update: {}, create: { userId } });
      await tx.userProfile.update({ where: { userId }, data: streakAfterVisit(profile, today) });

      const goal = await tx.studyGoal.findFirst({ where: { userId, isActive: true } });
      // Keeps the day in the history; a day that already has activity is left as it is.
      await tx.dailyStudyLog.createMany({
        data: [{ userId, studyDate: today, targetMinutesSnapshot: goal?.dailyTargetMinutes ?? 30, checkInCount: 1 }],
        skipDuplicates: true,
      });
    });
    return this.getStats(userId, timezone);
  }

  async getMyProfile(userId: string) {
    const record = await this.findProfile(userId);
    if (!record) {
      throw new NotFoundException('User profile not found');
    }
    return this.serializeProfileGraph(record);
  }

  async updateMyProfile(userId: string, dto: UpdateProfileDto) {
    const current = await this.findProfile(userId);
    if (!current) {
      throw new NotFoundException('User profile not found');
    }

    if (dto.timezone !== undefined && !isValidTimezone(dto.timezone)) {
      throw new BadRequestException(`Invalid IANA timezone "${dto.timezone}"`);
    }

    const nextFirstName = dto.firstName !== undefined ? dto.firstName.trim() : current.firstName;
    const nextLastName = dto.lastName !== undefined ? dto.lastName.trim() : current.lastName;
    const resolvedCountry = dto.country ?? dto.county;

    const userUpdate: {
      firstName?: string;
      lastName?: string;
      name?: string;
      country?: string;
      phone?: string;
      avatarUrl?: string | null;
    } = {};
    if (dto.firstName !== undefined) userUpdate.firstName = nextFirstName;
    if (dto.lastName !== undefined) userUpdate.lastName = nextLastName;
    if (dto.firstName !== undefined || dto.lastName !== undefined) {
      userUpdate.name = `${nextFirstName} ${nextLastName}`.trim() || current.name;
    }
    if (resolvedCountry !== undefined) userUpdate.country = resolvedCountry.trim();
    if (dto.phone !== undefined) userUpdate.phone = dto.phone.trim();
    if (dto.avatarUrl !== undefined) userUpdate.avatarUrl = dto.avatarUrl;

    const profileUpdate: {
      testModule?: IeltsModule;
      targetBand?: number | null;
      examDate?: Date | null;
      timezone?: string;
    } = {};
    if (dto.testModule !== undefined) profileUpdate.testModule = dto.testModule;
    if (dto.targetBand !== undefined) {
      profileUpdate.targetBand =
        dto.targetBand === null ? null : roundToIeltsBand(dto.targetBand);
    }
    if (dto.examDate !== undefined) {
      profileUpdate.examDate = dto.examDate === null ? null : parseStudyDateUtc(dto.examDate);
    }
    if (dto.timezone !== undefined) profileUpdate.timezone = dto.timezone;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (Object.keys(userUpdate).length > 0) {
        await tx.user.update({ where: { id: userId }, data: userUpdate });
      }
      await tx.userProfile.upsert({
        where: { userId },
        update: profileUpdate,
        create: {
          userId,
          testModule: profileUpdate.testModule ?? 'academic',
          targetBand: profileUpdate.targetBand ?? null,
          examDate: profileUpdate.examDate ?? null,
          timezone: profileUpdate.timezone ?? 'Asia/Bangkok',
        },
      });
      return this.findProfile(userId, tx);
    });
    if (!updated) {
      throw new NotFoundException('User profile not found');
    }
    return this.serializeProfileGraph(updated);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const current = await this.findProfile(userId);
    if (!current || !current.passwordHash) {
      throw new NotFoundException('User not found');
    }

    const matches = await Bun.password.verify(dto.currentPassword, current.passwordHash);
    if (!matches) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const newHash = await Bun.password.hash(dto.newPassword, {
      algorithm: 'argon2id',
    });

    // Change the password and sign out every session together.
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: newHash } }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { updated: true };
  }
}
