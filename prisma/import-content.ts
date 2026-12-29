/**
 * Loads the exam files in prisma/data/<skill> into the database.
 *
 *   bun run db:import                    create missing tests of every skill, leave the rest alone
 *   bun run db:import listening          only one skill
 *   bun run db:import reading --force    also replace tests whose content differs from the file
 *
 * Replacing a test deletes its old questions, and with them the answers people gave to those
 * questions, so it never happens without --force.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IeltsSkill } from '../src/generated/prisma/client';
import { HttpException } from '../src/common/exceptions/http.exception';
import { SkillSchema } from '../src/common/schemas/ielts.schema';
import { PrismaService } from '../src/database/prisma.service';
import { createAiProviders } from '../src/lib/ai/ai-providers';
import { createExamContentService } from '../src/modules/exam-content/exam-content.module';
import type { ImportAction } from '../src/modules/exam-content/exam-content.service';

const DATA_DIR = join(import.meta.dirname, 'data');
const SKILLS = SkillSchema.options;

/** Settings that the exam files themselves do not carry. */
const SETTINGS: Record<string, object> = {
  'four-day-week': { ieltsModuleOverride: 'academic' },
  'urban-allotment': { ieltsModuleOverride: 'academic' },
  'full-7': { difficulty: 'hard' },
  'full-8': { difficulty: 'hard' },
  // Listening is the same paper for both modules
  'listening-1': { ieltsModuleOverride: 'both' },
};

export function loadFiles(skill: IeltsSkill): { id: string }[] {
  const dir = join(DATA_DIR, skill);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((file) => {
      const content = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      if (`${content.id}.json` !== file) throw new Error(`${skill}/${file}: the id must match the file name`);
      return { ...content, ...SETTINGS[content.id] };
    });
}

type Summary = Record<ImportAction, string[]>;

export async function importContent(
  prisma: PrismaService,
  { skills = SKILLS, force = false }: { skills?: readonly IeltsSkill[]; force?: boolean } = {},
) {
  const service = createExamContentService(prisma, createAiProviders(null));
  const result: Partial<Record<IeltsSkill, Summary>> = {};
  for (const skill of skills) {
    const summary: Summary = { created: [], unchanged: [], replaced: [], different: [] };
    for (const file of loadFiles(skill)) {
      const { action, slug } = await service.import(skill, file, force);
      summary[action].push(slug);
    }
    result[skill] = summary;
  }
  return result as Record<IeltsSkill, Summary>;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const skills = SKILLS.filter((skill) => args.includes(skill));
  const unknown = args.filter((arg) => arg !== '--force' && !SKILLS.includes(arg as IeltsSkill));
  if (unknown.length) throw new Error(`Unknown: ${unknown.join(', ')}. Use ${SKILLS.join(', ')} or --force`);
  const prisma = new PrismaService();
  try {
    const result = await importContent(prisma, {
      ...(skills.length ? { skills } : {}),
      force: args.includes('--force'),
    });
    for (const [skill, summary] of Object.entries(result)) {
      for (const [action, slugs] of Object.entries(summary))
        if (slugs.length) console.info(`[${skill}] ${action}: ${slugs.join(', ')}`);
      if (summary.different.length) console.warn(`[${skill}] Run with --force to replace the tests listed as different.`);
    }
  } catch (error) {
    if (error instanceof HttpException) console.error(error.message, error.details ?? '');
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}
