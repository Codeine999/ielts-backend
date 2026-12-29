import { Elysia } from 'elysia';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { env } from '../../config/env.config';
import type { PrismaService } from '../../database/prisma.service';
import type { AuthGuardMacroApp } from '../../common/guards/auth.guard';
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '../../common/exceptions/http.exception';
import { hmacSha256Hex } from '../../common/utils/crypto.util';

const MS_PER_DAY = 86_400_000;

export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  async listActivePlans() {
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { priceSatang: 'asc' },
    });

    return plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      priceSatang: p.priceSatang,
      priceMajor: p.priceSatang / 100,
      currency: p.currency,
      billingInterval: p.billingInterval,
      entitlements: p.entitlements,
    }));
  }

  async getSubscriptionSummary(userId: string) {
    const [profile, activeSub, recentPayments] = await Promise.all([
      this.prisma.userProfile.findUnique({ where: { userId } }),
      this.prisma.subscription.findFirst({
        where: {
          userId,
          status: 'active',
          currentPeriodEnd: { gt: new Date() },
        },
        include: { plan: true },
      }),
      this.prisma.payment.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { plan: { select: { code: true, name: true } } },
      }),
    ]);

    return {
      isPro: Boolean(activeSub),
      aiCreditsBalance: profile?.aiCreditsBalance ?? 0,
      streakFreezeCount: profile?.streakFreezeCount ?? 0,
      subscription: activeSub
        ? {
            id: activeSub.id,
            status: activeSub.status,
            provider: activeSub.provider,
            planCode: activeSub.plan.code,
            planName: activeSub.plan.name,
            currentPeriodStart: activeSub.currentPeriodStart.toISOString(),
            currentPeriodEnd: activeSub.currentPeriodEnd.toISOString(),
            cancelAtPeriodEnd: activeSub.cancelAtPeriodEnd,
          }
        : null,
      recentPayments: recentPayments.map((pay) => ({
        id: pay.id,
        provider: pay.provider,
        providerPaymentId: pay.providerPaymentId,
        amountSatang: pay.amountSatang,
        currency: pay.currency,
        status: pay.status,
        plan: pay.plan,
        paidAt: pay.paidAt ? pay.paidAt.toISOString() : null,
        createdAt: pay.createdAt.toISOString(),
      })),
    };
  }

  async getCreditLedger(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [profile, items, total] = await Promise.all([
      this.prisma.userProfile.findUnique({ where: { userId } }),
      this.prisma.creditLedger.findMany({
        where: { userId },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.creditLedger.count({ where: { userId } }),
    ]);

    return {
      aiCreditsBalance: profile?.aiCreditsBalance ?? 0,
      items: items.map((entry) => ({
        id: entry.id,
        delta: entry.delta,
        reason: entry.reason,
        referenceId: entry.referenceId,
        createdAt: entry.createdAt.toISOString(),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async createCheckout(
    userId: string,
    dto: { planCode: string; provider?: 'stripe' | 'omise' | 'mock' },
  ) {
    const plan = await this.prisma.plan.findUnique({
      where: { code: dto.planCode },
    });
    if (!plan || !plan.isActive) {
      throw new NotFoundException(`Active plan "${dto.planCode}" not found`);
    }
    if (plan.priceSatang === 0) {
      throw new BadRequestException('Free plan does not require checkout');
    }

    const provider = dto.provider ?? 'mock';
    const providerPaymentId = `pay_${provider}_${crypto.randomUUID()}`;

    if (provider === 'mock') {
      const settled = await this.fulfillPlanPurchase({
        userId,
        planCode: plan.code,
        provider: 'mock',
        providerPaymentId,
      });
      return {
        mode: 'instant_mock_settlement' as const,
        providerPaymentId,
        ...settled,
      };
    }

    return {
      mode: 'redirect_checkout' as const,
      provider,
      planCode: plan.code,
      amountSatang: plan.priceSatang,
      currency: plan.currency,
      providerPaymentId,
      checkoutUrl: `https://checkout.bandwise.local/${provider}/${providerPaymentId}?plan=${plan.code}`,
    };
  }

  async cancelSubscription(userId: string) {
    const activeSub = await this.prisma.subscription.findFirst({
      where: {
        userId,
        status: 'active',
        currentPeriodEnd: { gt: new Date() },
      },
    });
    if (!activeSub) {
      throw new NotFoundException('No active subscription found');
    }

    const updated = await this.prisma.subscription.update({
      where: { id: activeSub.id },
      data: { cancelAtPeriodEnd: true },
    });

    return {
      id: updated.id,
      status: updated.status,
      cancelAtPeriodEnd: updated.cancelAtPeriodEnd,
      currentPeriodEnd: updated.currentPeriodEnd.toISOString(),
    };
  }

  private async fulfillPlanPurchase(input: {
    userId: string;
    planCode: string;
    provider: string;
    providerPaymentId: string;
    rawWebhook?: Record<string, unknown>;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const existingPayment = await tx.payment.findUnique({
        where: { providerPaymentId: input.providerPaymentId },
      });
      if (existingPayment) {
        return { duplicate: true, paymentId: existingPayment.id };
      }

      const plan = await tx.plan.findUnique({ where: { code: input.planCode } });
      if (!plan) {
        throw new NotFoundException(`Plan "${input.planCode}" not found`);
      }

      const now = new Date();
      const entitlements = (plan.entitlements ?? {}) as {
        monthlyAiCredits?: number;
        monthlyStreakFreezes?: number;
        creditDelta?: number;
      };

      let subscriptionId: string | null = null;

      if (plan.billingInterval === 'month' || plan.billingInterval === 'year') {
        const durationDays = plan.billingInterval === 'year' ? 365 : 30;
        const periodEnd = new Date(now.getTime() + durationDays * MS_PER_DAY);

        // Mark any old active subscription expired before creating/updating
        const existingActive = await tx.subscription.findFirst({
          where: { userId: input.userId, status: 'active' },
        });

        if (existingActive) {
          const updatedSub = await tx.subscription.update({
            where: { id: existingActive.id },
            data: {
              planId: plan.id,
              provider: input.provider,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              cancelAtPeriodEnd: false,
            },
          });
          subscriptionId = updatedSub.id;
        } else {
          const createdSub = await tx.subscription.create({
            data: {
              userId: input.userId,
              planId: plan.id,
              provider: input.provider,
              providerSubscriptionId: `sub_${input.provider}_${crypto.randomUUID()}`,
              status: 'active',
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
            },
          });
          subscriptionId = createdSub.id;
        }
      }

      const creditGrant = entitlements.creditDelta ?? entitlements.monthlyAiCredits ?? 0;
      const freezeGrant = entitlements.monthlyStreakFreezes ?? 0;

      if (creditGrant > 0 || freezeGrant > 0) {
        await tx.userProfile.upsert({
          where: { userId: input.userId },
          update: {
            ...(creditGrant > 0 ? { aiCreditsBalance: { increment: creditGrant } } : {}),
            ...(freezeGrant > 0 ? { streakFreezeCount: { increment: freezeGrant } } : {}),
          },
          create: {
            userId: input.userId,
            aiCreditsBalance: 3 + creditGrant,
            streakFreezeCount: 1 + freezeGrant,
          },
        });

        if (creditGrant > 0) {
          await tx.creditLedger.create({
            data: {
              userId: input.userId,
              delta: creditGrant,
              reason: `plan_purchase:${plan.code}`,
            },
          });
        }
      }

      const payment = await tx.payment.create({
        data: {
          userId: input.userId,
          subscriptionId,
          planId: plan.id,
          provider: input.provider,
          providerPaymentId: input.providerPaymentId,
          amountSatang: plan.priceSatang,
          currency: plan.currency,
          status: 'succeeded',
          rawWebhook: input.rawWebhook
            ? (input.rawWebhook as Prisma.InputJsonValue)
            : Prisma.DbNull,
          paidAt: now,
        },
      });

      return {
        duplicate: false,
        paymentId: payment.id,
        subscriptionId,
        creditsGranted: creditGrant,
      };
    });
  }

  async handleWebhook(
    rawPayloadText: string,
    signatureHeader: string | undefined,
    payload: {
      provider: string;
      providerPaymentId: string;
      userId: string;
      planCode: string;
      status: string;
    },
  ) {
    const expectedSig = await hmacSha256Hex(env.BILLING_WEBHOOK_SECRET, rawPayloadText);
    if (!signatureHeader || signatureHeader !== expectedSig) {
      throw new UnauthorizedException('Invalid billing webhook signature');
    }

    if (payload.status !== 'succeeded') {
      return { processed: false, status: payload.status };
    }

    const result = await this.fulfillPlanPurchase({
      userId: payload.userId,
      planCode: payload.planCode,
      provider: payload.provider,
      providerPaymentId: payload.providerPaymentId,
      rawWebhook: payload as unknown as Record<string, unknown>,
    });

    return { processed: true, ...result };
  }
}

export function createBillingModule(prisma: PrismaService, guards: AuthGuardMacroApp) {
  const service = new BillingService(prisma);

  return new Elysia({ name: 'billing-controller', prefix: '/api/billing' })
    .use(guards.authGuard)
    .get(
      '/plans',
      async () => {
        const plans = await service.listActivePlans();
        return { success: true, data: plans };
      },
      {
        detail: {
          tags: ['Billing'],
          summary: 'List active Bandwise subscription plans & AI credit top-up packs',
        },
      },
    )
    .get(
      '/subscription',
      async ({ user }) => {
        const result = await service.getSubscriptionSummary(user.id);
        return { success: true, data: result };
      },
      {
        auth: true,
        detail: {
          tags: ['Billing'],
          summary: 'Get current user subscription status, AI credits & payment history',
        },
      },
    )
    .get(
      '/credits',
      async ({ user, query }) => {
        const result = await service.getCreditLedger(
          user.id,
          query.page ?? 1,
          query.limit ?? 20,
        );
        return { success: true, data: result };
      },
      {
        auth: true,
        query: z.object({
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(20),
        }),
        detail: {
          tags: ['Billing'],
          summary: 'List AI grading credit ledger transactions',
        },
      },
    )
    .post(
      '/checkout',
      async ({ user, body, set }) => {
        const result = await service.createCheckout(user.id, body);
        set.status = 201;
        return { success: true, data: result };
      },
      {
        auth: true,
        body: z.object({
          planCode: z.string().min(2),
          provider: z.enum(['stripe', 'omise', 'mock']).optional(),
        }),
        detail: {
          tags: ['Billing'],
          summary: 'Initiate checkout for a subscription plan or AI credit pack',
        },
      },
    )
    .post(
      '/subscription/cancel',
      async ({ user }) => {
        const result = await service.cancelSubscription(user.id);
        return { success: true, data: result };
      },
      {
        auth: true,
        detail: {
          tags: ['Billing'],
          summary: 'Cancel active subscription at period end',
        },
      },
    )
    .post(
      '/webhook',
      async ({ request, headers }) => {
        const rawText = await request.text();
        let parsed: {
          provider: string;
          providerPaymentId: string;
          userId: string;
          planCode: string;
          status: string;
        };
        try {
          parsed = JSON.parse(rawText);
        } catch {
          throw new BadRequestException('Invalid JSON webhook payload');
        }
        const result = await service.handleWebhook(
          rawText,
          headers['x-webhook-signature'],
          parsed,
        );
        return { success: true, data: result };
      },
      {
        parse: 'none',
        detail: {
          tags: ['Billing'],
          summary: 'Payment provider webhook receiver (HMAC-SHA256 verified & idempotent)',
        },
      },
    );
}
