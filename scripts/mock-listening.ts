/**
 * Creates a throwaway Listening paper with random questions and uses one audio file for all 4 parts.
 * The questions have nothing to do with the recording: it is for trying out the exam room.
 *
 *   bun run mock:listening path/to/audio.mp3
 */
import { storageService } from '../src/common/storage/storage.service';
import { prismaService } from '../src/database/prisma.service';
import { createLlm } from '../src/infra/llm';
import { createAiProviders } from '../src/lib/ai/ai-providers';
import { createExamContentService } from '../src/modules/exam-content/exam-content.module';

const file = process.argv[2];
if (!file || !(await Bun.file(file).exists())) {
  console.error('Usage: bun run mock:listening <audio.mp3>');
  process.exit(1);
}
const probe = Bun.spawnSync(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
const seconds = Math.ceil(Number(probe.stdout.toString()));
if (!seconds) throw new Error('Could not read the length of the file. Is ffprobe installed?');

const WORDS = ['river', 'ticket', 'library', 'garden', 'Monday', 'silver', 'museum', 'harbour', 'camera', 'winter',
  'bicycle', 'market', 'station', 'window', 'doctor', 'yellow', 'bridge', 'coffee', 'island', 'teacher'];
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
const sample = <T>(list: readonly T[], count: number) => list.toSorted(() => Math.random() - 0.5).slice(0, count);

const answers: Record<number, string> = {};
let next = 1;
const questions = (count: number, make: (n: number) => { text: string; answer: string; options?: string[] }) =>
  Array.from({ length: count }, () => {
    const question = { n: next++, ...make(next - 1) };
    answers[question.n] = question.answer;
    return question;
  });
const range = (count: number) => `Questions ${next}–${next + count - 1}`;

const completion = () => ({
  type: 'input' as const,
  title: range(10),
  instruction: 'Complete the notes below. Write ONE WORD ONLY for each answer.',
  questions: questions(10, (n) => ({ text: `Note ${n}: the ${pick(WORDS)} is next to the ___`, answer: pick(WORDS) })),
});
const choice = () => ({
  type: 'mcq' as const,
  title: range(5),
  instruction: 'Choose the correct letter, A, B or C.',
  questions: questions(5, (n) => ({
    text: `Question ${n}: what does the speaker say about the ${pick(WORDS)}?`,
    options: sample(WORDS, 3).map((word) => `It is about the ${word}`),
    answer: pick(['A', 'B', 'C']),
  })),
});
const matching = () => {
  const letters = ['A', 'B', 'C', 'D', 'E'];
  return {
    type: 'match' as const,
    title: range(5),
    instruction: 'Which comment matches each item? Choose the correct letter, A–E.',
    list: letters.map((letter) => `${letter}  near the ${pick(WORDS)}`),
    options: letters,
    questions: questions(5, () => ({ text: `the ${pick(WORDS)}`, answer: pick(letters) })),
  };
};

const parts = [1, 2, 3, 4].map((number) => {
  const first = next;
  const sections = number === 1 || number === 4 ? [completion()] : [choice(), matching()];
  const topic = `Mock ${pick(WORDS)} talk`;
  return {
    id: `P${number}`,
    title: `Part ${number}`,
    subtitle: `Questions ${first}–${next - 1}`,
    intro: `${topic} — Randomly generated practice questions.`,
    texts: [
      {
        title: topic,
        paragraphs: Array.from({ length: next - first }, (_, i) => ({
          id: '',
          text: `Narrator: For question ${first + i}, the answer is ${answers[first + i]}.`,
        })),
      },
    ],
    sections,
  };
});

const slug = `listening-mock-${Date.now().toString(36)}`;
const content = createExamContentService(prismaService, createAiProviders(createLlm()), storageService);
if (!storageService.isConfigured) throw new Error('STORAGE_* in .env is not set up');

await content.import('listening', {
  id: slug,
  kind: 'full',
  title: `Listening Mock ${slug.slice(-4).toUpperCase()}`,
  module: 'Academic / General Training',
  minutes: Math.max(1, Math.round((seconds * parts.length) / 60)),
  parts,
});
for (const { id } of parts) {
  const upload = await content.createAudioUploadUrl(slug, id, 'audio/mpeg');
  const put = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: Bun.file(file) });
  if (!put.ok) throw new Error(`Upload of ${id} failed (${put.status}): ${await put.text()}`);
  await content.attachAudio(slug, id, { objectKey: upload.objectKey, durationSeconds: seconds });
  console.log(`✓ ${id}: ${seconds}s`);
}
await prismaService.onModuleDestroy();

console.log(`\nCreated ${slug}, ${next - 1} questions, ${seconds * parts.length} seconds`);
console.log(`Answer key: ${Object.entries(answers).map(([n, a]) => `${n}=${a}`).join('  ')}`);
