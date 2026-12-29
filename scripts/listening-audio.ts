/**
 * Uploads recordings for a Listening paper that is already in the database and attaches them to its parts.
 * Give one file per part in order, or a single file to use for every part. Existing answers are kept.
 *
 *   bun run listening:audio listening-1 P1.mp3 P2.mp3 P3.mp3 P4.mp3
 *   bun run listening:audio listening-1 any.mp3
 */
import { storageService } from '../src/common/storage/storage.service';
import { prismaService } from '../src/database/prisma.service';
import { createLlm } from '../src/infra/llm';
import { createAiProviders } from '../src/lib/ai/ai-providers';
import { createExamContentService } from '../src/modules/exam-content/exam-content.module';

const TYPES: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm' };

const [slug, ...files] = process.argv.slice(2);
if (!slug || files.length === 0) {
  console.error('Usage: bun run listening:audio <paper id> <audio file for each part, or one for all>');
  process.exit(1);
}
if (!storageService.isConfigured) throw new Error('Set STORAGE_* in .env first');

// Everything is checked before the first upload, so a typo cannot leave half a paper changed.
const recordings = await Promise.all(
  files.map(async (path) => {
    if (!(await Bun.file(path).exists())) throw new Error(`No such file: ${path}`);
    const contentType = TYPES[path.split('.').at(-1)!.toLowerCase()];
    if (!contentType) throw new Error(`${path}: use ${Object.keys(TYPES).join(', ')}`);
    const probe = Bun.spawnSync(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]);
    const seconds = Math.ceil(Number(probe.stdout.toString()));
    if (!seconds) throw new Error(`Could not read the length of ${path}`);
    return { path, contentType, seconds };
  }),
);

try {
  const test = await prismaService.test.findUnique({
    where: { slug },
    include: { sections: { orderBy: { sectionNumber: 'asc' } } },
  });
  if (!test || test.skill !== 'listening') throw new Error(`There is no Listening paper "${slug}"`);
  if (files.length !== 1 && files.length !== test.sections.length)
    throw new Error(`"${slug}" has ${test.sections.length} parts but ${files.length} files were given`);

  const content = createExamContentService(prismaService, createAiProviders(createLlm()), storageService);
  for (const [i, { partKey }] of test.sections.entries()) {
    const { path, contentType, seconds } = recordings[i] ?? recordings[0]!;
    const upload = await content.createAudioUploadUrl(slug, partKey!, contentType);
    const put = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: Bun.file(path) });
    if (!put.ok) throw new Error(`Upload of ${partKey} failed (${put.status}): ${await put.text()}`);
    const { audioUrl } = await content.attachAudio(slug, partKey!, { objectKey: upload.objectKey, durationSeconds: seconds });
    console.log(`✓ ${partKey}: ${seconds}s ${audioUrl}`);
  }
} finally {
  await prismaService.onModuleDestroy();
}
