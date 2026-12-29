import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env by itself. In Docker the variables come from compose instead.
if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'bun prisma/seed.ts' },
  // Empty when only generating the client (e.g. in the Docker build); migrate commands need the real URL.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
