/**
 * Records the examiner's voice for Speaking papers that have none yet.
 *
 *   bun run speaking:audio                  every paper
 *   bun run speaking:audio speaking-1       one paper
 *   bun run speaking:audio speaking-1 --force   record it again, for example with another TTS_VOICE
 *
 * Needs LLM_API_KEY (an OpenRouter key) and the public bucket of STORAGE_*.
 */
import { storageService } from '../src/common/storage/storage.service';
import { env } from '../src/config/env.config';
import { prismaService } from '../src/database/prisma.service';
import { openRouterSpeech, recordQuestions } from '../src/modules/attempts/ielts/speaking/question-audio';

if (!env.LLM_API_KEY) throw new Error('Set LLM_API_KEY in .env first');
if (!storageService.isConfigured) throw new Error('Set STORAGE_* in .env first');

const args = process.argv.slice(2);
const speak = openRouterSpeech({
  apiKey: env.LLM_API_KEY,
  baseUrl: env.LLM_BASE_URL,
  model: env.TTS_MODEL,
  voice: env.TTS_VOICE,
});
const report = await recordQuestions(prismaService, storageService, speak, {
  slug: args.find((a) => !a.startsWith('--')),
  force: args.includes('--force'),
});
console.table(report);
await prismaService.onModuleDestroy();
