import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { env } from '../config/env.config';

export class PrismaService extends PrismaClient {
  private isConnected = false;

  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
      log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.isConnected) return;
    await this.$connect();
    this.isConnected = true;
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.isConnected) return;
    await this.$disconnect();
    this.isConnected = false;
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number }> {
    const start = performance.now();
    try {
      await this.$queryRaw`SELECT 1`;
      return { ok: true, latencyMs: Math.round((performance.now() - start) * 100) / 100 };
    } catch {
      return { ok: false, latencyMs: Math.round((performance.now() - start) * 100) / 100 };
    }
  }
}

export const prismaService = new PrismaService();
