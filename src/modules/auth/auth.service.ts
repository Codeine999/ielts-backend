import { Prisma, type IeltsModule, type UserRole } from '../../generated/prisma/client';
import { recordBestBand } from '../attempts/ielts/shared/rewards';
import type { PrismaService } from '../../database/prisma.service';
import { env } from '../../config/env.config';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '../../common/exceptions/http.exception';
import { generateOpaqueToken, sha256Hex } from '../../common/utils/crypto.util';
import { getStudyDateContext, parseStudyDateUtc, resolveSafeTimezone } from '../../common/utils/timezone.util';
import { liveStreak } from '../../common/utils/study-stats.util';
import { roundToIeltsBand } from '../../common/utils/band-calculator.util';
import type {
  CreateGuestSessionDto,
  LoginDto,
  LogoutDto,
  RegisterDto,
} from './dto/auth.dto';
import type { GoogleProfile } from './google-oauth';

interface NewStudent {
  email: string;
  passwordHash?: string;
  googleSub?: string;
  firstName: string;
  lastName: string;
  name: string;
  country?: string;
  phone?: string;
  timezone: string;
  testModule?: IeltsModule;
  targetBand?: number;
  examDate?: Date;
}

export interface AccessJwtSigner {
  sign(payload: { sub: string; email: string; role: UserRole }): Promise<string>;
}

const MS_PER_DAY = 86_400_000;

/** A function, so "subscription still active" is judged at the time of each query. */
const userInclude = () =>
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
  }) satisfies Prisma.UserInclude;

type UserRecord = Prisma.UserGetPayload<{ include: ReturnType<typeof userInclude> }>;

export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  private findUser(where: Prisma.UserWhereUniqueInput) {
    return this.prisma.user.findUnique({ where, include: userInclude() });
  }

  private async claimGuestSessionToUser(tokenHash: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.guestSession.findUnique({
        where: { tokenHash },
        include: {
          attempts: {
            include: {
              answers: {
                include: { question: true },
              },
            },
            orderBy: { startedAt: 'asc' },
          },
          studyGoals: {
            where: { isActive: true },
            take: 1,
          },
        },
      });

      if (!session) {
        return { claimed: false, reason: 'NOT_FOUND' as const, migratedAttempts: 0 };
      }

      if (session.claimedByUserId && session.claimedByUserId !== userId) {
        return { claimed: false, reason: 'ALREADY_CLAIMED' as const, migratedAttempts: 0 };
      }

      let migratedAttempts = 0;
      for (const attempt of session.attempts) {
        if (attempt.userId === userId) continue;

        const existingMax = await tx.testAttempt.aggregate({
          where: { userId, testId: attempt.testId },
          _max: { attemptNumber: true },
        });
        const nextAttemptNumber = (existingMax._max.attemptNumber ?? 0) + 1;

        await tx.testAttempt.update({
          where: { id: attempt.id },
          data: {
            userId,
            attemptNumber: nextAttemptNumber,
          },
        });
        migratedAttempts += 1;

        // Sync wrong answers into user's Mistake Bank
        if (attempt.status === 'submitted' || attempt.status === 'graded') {
          await recordBestBand(tx, attempt.id);
          for (const ans of attempt.answers) {
            if (ans.isCorrect === false) {
              await tx.mistakeEntry.upsert({
                where: {
                  userId_questionId: {
                    userId,
                    questionId: ans.questionId,
                  },
                },
                update: {
                  wrongCount: { increment: 1 },
                  lastAttemptId: attempt.id,
                  lastUserAnswer: ans.userAnswer,
                },
                create: {
                  userId,
                  questionId: ans.questionId,
                  lastAttemptId: attempt.id,
                  skill: attempt.skill,
                  questionType: ans.question.questionType,
                  wrongCount: 1,
                  lastUserAnswer: ans.userAnswer,
                  status: 'unreviewed',
                },
              });
            }
          }
        }
      }

      // Migrate active guest study goal if user does not already have one
      const userActiveGoal = await tx.studyGoal.findFirst({
        where: { userId, isActive: true },
      });
      const guestGoal = session.studyGoals[0];
      let migratedGoal = false;

      if (guestGoal) {
        if (!userActiveGoal) {
          await tx.studyGoal.update({
            where: { id: guestGoal.id },
            data: {
              userId,
              guestSessionId: null,
              isActive: true,
            },
          });
          migratedGoal = true;
        } else {
          await tx.studyGoal.update({
            where: { id: guestGoal.id },
            data: { isActive: false },
          });
        }
      }

      await tx.placementAttempt.updateMany({
        where: { guestSessionId: session.id },
        data: { userId, guestSessionId: null },
      });

      await tx.guestSession.update({
        where: { id: session.id },
        data: {
          claimedByUserId: userId,
          claimedAt: new Date(),
          lastActiveAt: new Date(),
        },
      });

      return {
        claimed: true,
        reason: null,
        guestSessionId: session.id,
        migratedAttempts,
        migratedGoal,
      };
    });
  }

  private serializeUser(record: UserRecord) {
    const isPro = record.role === 'admin' || record.subscriptions.length > 0;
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
            totalStudySeconds: record.profile.totalStudySeconds,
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
    };
  }

  private async issueTokens(
    jwtSigner: AccessJwtSigner,
    user: { id: string; email: string; role: UserRole },
  ) {
    const accessToken = await jwtSigner.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    const refreshToken = generateOpaqueToken('bw_rt');
    const tokenHash = await sha256Hex(refreshToken);
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY);

    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash, expiresAt },
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      refreshExpiresAt: expiresAt.toISOString(),
    };
  }

  /** A new account with its profile and welcome credits, however the person signs in. */
  private createStudent(student: NewStudent) {
    const { timezone, testModule = 'academic', targetBand, examDate, ...identity } = student;
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          ...identity,
          role: 'student',
          profile: {
            create: {
              testModule,
              targetBand: targetBand ?? null,
              examDate: examDate ?? null,
              timezone,
              aiCreditsBalance: 3,
              streakFreezeCount: 1,
            },
          },
          creditLedger: {
            create: { delta: 3, reason: 'signup_welcome_credits' },
          },
        },
      });

      if (targetBand !== undefined) {
        await tx.studyGoal.create({
          data: {
            userId: user.id,
            testModule,
            targetOverallBand: targetBand,
            examDate: examDate ?? null,
            isActive: true,
          },
        });
      }

      return user;
    });
  }

  async register(dto: RegisterDto, jwtSigner: AccessJwtSigner, headerGuestToken?: string | null) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const country = (dto.country ?? dto.county)?.trim();

    if (!country) {
      throw new BadRequestException('Country is required (provide `country` or `county`)');
    }

    const firstName = dto.firstName.trim();
    const lastName = dto.lastName.trim();
    const phone = dto.phone.trim();

    if (!firstName || !lastName) {
      throw new BadRequestException('First name and last name are required');
    }

    const existing = await this.findUser({ email: normalizedEmail });
    if (existing) {
      throw new ConflictException('An account with this email already exists', {
        email: normalizedEmail,
      });
    }

    const passwordHash = await Bun.password.hash(dto.password, {
      algorithm: 'argon2id',
    });

    const testModule = dto.testModule ?? 'academic';
    const targetBand = dto.targetBand !== undefined ? roundToIeltsBand(dto.targetBand) : undefined;
    const examDate = dto.examDate ? parseStudyDateUtc(dto.examDate) : undefined;
    const timezone = resolveSafeTimezone(dto.timezone);

    const created = await this.createStudent({
      email: normalizedEmail,
      passwordHash,
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      country,
      phone,
      timezone,
      testModule,
      targetBand,
      examDate,
    });

    const guestTokenToClaim = dto.guestToken ?? headerGuestToken ?? undefined;
    let guestClaim: { claimed: boolean; migratedAttempts: number } | null = null;
    if (guestTokenToClaim) {
      const tokenHash = await sha256Hex(guestTokenToClaim);
      const claimResult = await this.claimGuestSessionToUser(tokenHash, created.id);
      guestClaim = {
        claimed: claimResult.claimed,
        migratedAttempts: claimResult.migratedAttempts,
      };
    }

    const fullUser = await this.findUser({ id: created.id });
    if (!fullUser) {
      throw new NotFoundException('User could not be loaded after registration');
    }

    const tokens = await this.issueTokens(jwtSigner, fullUser);

    return {
      user: this.serializeUser(fullUser),
      tokens,
      ...(guestClaim ? { guestClaim } : {}),
    };
  }

  async login(dto: LoginDto, jwtSigner: AccessJwtSigner, headerGuestToken?: string | null) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.findUser({ email: normalizedEmail });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validPassword = await Bun.password.verify(dto.password, user.passwordHash);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const guestTokenToClaim = dto.guestToken ?? headerGuestToken ?? undefined;
    let guestClaim: { claimed: boolean; migratedAttempts: number } | null = null;
    if (guestTokenToClaim) {
      const tokenHash = await sha256Hex(guestTokenToClaim);
      const claimResult = await this.claimGuestSessionToUser(tokenHash, user.id);
      guestClaim = {
        claimed: claimResult.claimed,
        migratedAttempts: claimResult.migratedAttempts,
      };
    }

    const refreshedUser = guestClaim?.claimed
      ? ((await this.findUser({ id: user.id })) ?? user)
      : user;

    const tokens = await this.issueTokens(jwtSigner, refreshedUser);

    return {
      user: this.serializeUser(refreshedUser),
      tokens,
      ...(guestClaim ? { guestClaim } : {}),
    };
  }

  /**
   * Finds, links or creates the account of someone Google has identified.
   *
   * `linked` means an account that had a password now belongs to this Google account. We never
   * check that whoever registers owns the email address, so that password may have been set by
   * someone else, waiting for the owner to arrive. Google does check, so the password and every
   * open session are dropped at that moment.
   */
  async loginWithGoogle(google: GoogleProfile, timezone: string | undefined, jwtSigner: AccessJwtSigner) {
    if (!google.emailVerified) {
      throw new ForbiddenException('Google has not verified this email address', undefined, 'GOOGLE_REJECTED');
    }

    let account: { userId: string; linked: boolean };
    try {
      account = await this.resolveGoogleAccount(google, timezone);
    } catch (error) {
      // Two sign-ins at once: the other one created the account first, so now it can be found.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      account = await this.resolveGoogleAccount(google, timezone);
    }

    const user = await this.findUser({ id: account.userId });
    if (!user) throw new NotFoundException('User could not be loaded after Google login');
    return { tokens: await this.issueTokens(jwtSigner, user), linked: account.linked };
  }

  private async resolveGoogleAccount(google: GoogleProfile, timezone?: string) {
    const known = await this.prisma.user.findUnique({ where: { googleSub: google.sub } });
    if (known) return { userId: known.id, linked: false };

    const sameEmail = await this.prisma.user.findUnique({ where: { email: google.email } });
    if (sameEmail) {
      if (sameEmail.googleSub) {
        throw new ForbiddenException(
          'This email belongs to an account linked to another Google account',
          undefined,
          'GOOGLE_REJECTED',
        );
      }
      await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: sameEmail.id },
          data: { googleSub: google.sub, passwordHash: null },
        }),
        this.revokeRefreshTokens({ userId: sameEmail.id }),
      ]);
      return { userId: sameEmail.id, linked: true };
    }

    const name = `${google.firstName} ${google.lastName}`.trim();
    const created = await this.createStudent({
      email: google.email,
      googleSub: google.sub,
      firstName: google.firstName,
      lastName: google.lastName,
      name: name || google.email.split('@')[0]!,
      timezone: resolveSafeTimezone(timezone),
    });
    return { userId: created.id, linked: false };
  }

  async refresh(refreshToken: string | undefined, jwtSigner: AccessJwtSigner) {
    const tokenHash = await sha256Hex(refreshToken?.trim() ?? '');
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.revokedAt !== null || stored.expiresAt <= new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const nextRawRefreshToken = generateOpaqueToken('bw_rt');
    const nextHash = await sha256Hex(nextRawRefreshToken);
    const nextExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY);

    // Revoke the old token and issue the new one together. Only one of two simultaneous
    // requests finds the token still valid, so a token cannot be spent twice.
    await this.prisma.$transaction(async (tx) => {
      const spent = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (spent.count === 0) throw new UnauthorizedException('Invalid or expired refresh token');
      await tx.refreshToken.create({
        data: { userId: stored.userId, tokenHash: nextHash, expiresAt: nextExpiresAt },
      });
    });

    const accessToken = await jwtSigner.sign({
      sub: stored.user.id,
      email: stored.user.email,
      role: stored.user.role,
    });

    const fullUser = await this.findUser({ id: stored.userId });
    if (!fullUser) {
      throw new UnauthorizedException('User account no longer exists');
    }

    return {
      user: this.serializeUser(fullUser),
      tokens: {
        accessToken,
        refreshToken: nextRawRefreshToken,
        expiresIn: env.JWT_ACCESS_EXPIRES_IN,
        refreshExpiresAt: nextExpiresAt.toISOString(),
      },
    };
  }

  private revokeRefreshTokens(where: Prisma.RefreshTokenWhereInput) {
    return this.prisma.refreshToken.updateMany({
      where: { ...where, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async logout(dto: LogoutDto, userId?: string) {
    if (dto.allDevices && userId) {
      await this.revokeRefreshTokens({ userId });
      return { loggedOut: true, scope: 'all_devices' as const };
    }

    if (dto.refreshToken) {
      const tokenHash = await sha256Hex(dto.refreshToken.trim());
      await this.revokeRefreshTokens({ tokenHash, ...(userId ? { userId } : {}) });
      return { loggedOut: true, scope: 'single_session' as const };
    }

    if (userId) {
      await this.revokeRefreshTokens({ userId });
      return { loggedOut: true, scope: 'all_devices' as const };
    }

    throw new BadRequestException('Provide refreshToken or authenticate to log out');
  }

  async getMe(userId: string) {
    const user = await this.findUser({ id: userId });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return {
      user: this.serializeUser(user),
    };
  }

  async createGuestSession(dto?: CreateGuestSessionDto) {
    const guestToken = generateOpaqueToken('bw_guest');
    const tokenHash = await sha256Hex(guestToken);
    const testModule = dto?.testModule ?? 'academic';
    const timezone = resolveSafeTimezone(dto?.timezone);
    const expiresAt = new Date(Date.now() + 30 * MS_PER_DAY);

    const band = (value?: number) => (value !== undefined ? roundToIeltsBand(value) : null);

    const { session, activeGoal } = await this.prisma.$transaction(async (tx) => {
      const session = await tx.guestSession.create({
        data: { tokenHash, testModule, timezone, expiresAt },
      });

      const activeGoal =
        dto?.targetOverallBand !== undefined
          ? await tx.studyGoal.create({
              data: {
                guestSessionId: session.id,
                testModule,
                targetOverallBand: roundToIeltsBand(dto.targetOverallBand),
                targetReadingBand: band(dto.targetReadingBand),
                targetListeningBand: band(dto.targetListeningBand),
                targetWritingBand: band(dto.targetWritingBand),
                targetSpeakingBand: band(dto.targetSpeakingBand),
                isActive: true,
              },
            })
          : null;

      return { session, activeGoal };
    });

    return {
      guestSession: {
        id: session.id,
        guestToken,
        testModule: session.testModule,
        timezone: session.timezone,
        expiresAt: session.expiresAt.toISOString(),
        createdAt: session.createdAt.toISOString(),
        activeGoal: activeGoal
          ? {
              id: activeGoal.id,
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
                activeGoal.targetSpeakingBand !== null
                  ? Number(activeGoal.targetSpeakingBand)
                  : null,
            }
          : null,
      },
    };
  }

  async getGuestSession(rawToken: string | null) {
    if (!rawToken) {
      throw new UnauthorizedException('X-Guest-Token header is required');
    }

    const tokenHash = await sha256Hex(rawToken);
    const session = await this.prisma.guestSession.findUnique({
      where: { tokenHash },
      include: {
        studyGoals: { where: { isActive: true }, take: 1 },
        _count: { select: { attempts: true } },
      },
    });
    if (!session || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Guest session not found or expired');
    }

    const activeGoal = session.studyGoals[0] ?? null;
    return {
      guestSession: {
        id: session.id,
        testModule: session.testModule,
        timezone: session.timezone,
        claimedByUserId: session.claimedByUserId,
        attemptCount: session._count.attempts,
        expiresAt: session.expiresAt.toISOString(),
        createdAt: session.createdAt.toISOString(),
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
                activeGoal.targetSpeakingBand !== null
                  ? Number(activeGoal.targetSpeakingBand)
                  : null,
            }
          : null,
      },
    };
  }

  async claimGuestSession(userId: string, rawGuestToken?: string | null) {
    if (!rawGuestToken) {
      throw new BadRequestException('guestToken in body or X-Guest-Token header is required');
    }

    const tokenHash = await sha256Hex(rawGuestToken.trim());
    const result = await this.claimGuestSessionToUser(tokenHash, userId);

    if (!result.claimed) {
      if (result.reason === 'NOT_FOUND') {
        throw new NotFoundException('Guest session not found');
      }
      throw new ConflictException('Guest session has already been claimed by another user');
    }

    return result;
  }
}
