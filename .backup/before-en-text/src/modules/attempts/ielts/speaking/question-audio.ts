import type { Prisma } from '../../../../generated/prisma/client';
import { ConflictException } from '../../../../common/exceptions/http.exception';
import type { IStorageProvider } from '../../../../common/storage/storage.service';
import type { PrismaService } from '../../../../database/prisma.service';
import { speakingAudio, speakingClips } from '../../../exam-content/speaking/speaking.content';

/** Text to an MP3 of someone saying it. */
export type Speak = (text: string) => Promise<ArrayBuffer>;

/** OpenRouter's speech endpoint, which answers with the audio itself. */
export const openRouterSpeech =
  (options: { apiKey: string; baseUrl: string; model: string; voice: string }): Speak =>
  async (input) => {
    const res = await fetch(`${options.baseUrl.replace(/\/+$/, '')}/audio/speech`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: options.model, voice: options.voice, input, response_format: 'mp3' }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Text to speech failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.arrayBuffer();
  };

/**
 * Records the questions of Speaking papers into the public bucket. Every candidate hears the same
 * files, so a paper is recorded once; `force` records it again.
 */
export async function recordQuestions(
  prisma: PrismaService,
  storage: IStorageProvider,
  speak: Speak,
  { slug, force = false }: { slug?: string; force?: boolean } = {},
) {
  const tests = await prisma.test.findMany({
    where: { skill: 'speaking', ...(slug ? { slug } : {}) },
    include: { sections: { orderBy: { sectionNumber: 'asc' } } },
    orderBy: { slug: 'asc' },
  });
  const report = [];
  for (const test of tests) {
    // All parts are read before anything is paid for, so a paper in an older format is skipped whole
    let clips;
    try {
      clips = test.sections.map((section) => speakingClips(section.sectionNumber, section.content, test.slug));
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      report.push({ slug: test.slug, recorded: 0, skipped: 'older content format' });
      continue;
    }
    let recorded = 0;
    for (const [i, section] of test.sections.entries()) {
      const audio = force ? {} : speakingAudio(section.content);
      for (const { key, text } of clips[i]!) {
        if (audio[key]) continue;
        const objectKey = `speaking-questions/${test.slug}/${section.sectionNumber}-${key}-${crypto.randomUUID()}.mp3`;
        await storage.putObject(objectKey, await speak(text), 'audio/mpeg');
        audio[key] = storage.publicUrl(objectKey);
        recorded++;
        // Saved one by one, so a run that stops half way is not paid for twice
        await prisma.testSection.update({
          where: { id: section.id },
          data: { content: { ...(section.content as Prisma.JsonObject), audio } },
        });
      }
    }
    report.push({ slug: test.slug, recorded });
  }
  return report;
}
