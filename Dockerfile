FROM oven/bun:1.4.3-alpine
WORKDIR /app

COPY package.json bun.lock prisma.config.ts ./
COPY prisma/schema.prisma prisma/schema.prisma
RUN bun install --frozen-lockfile

COPY --chown=bun:bun tsconfig.json ./
COPY --chown=bun:bun prisma prisma
COPY --chown=bun:bun src src

USER bun
EXPOSE 3001
# Bring the schema up to date and add missing tests before serving.
CMD ["sh", "-c", "bun run db:deploy && bun run db:import && exec bun src/main.ts"]
