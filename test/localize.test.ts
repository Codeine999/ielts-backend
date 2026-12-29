import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Elysia } from 'elysia';
import { createApp } from '../src/app.module';
import { CEFR_LEVELS } from '../src/common/utils/cefr.util';
import { inEnglish, localizeResponses, toEnglish } from '../src/i18n/localize';
import { PLACEMENT_ITEMS } from '../src/modules/placement/placement-content';
import * as planContent from '../src/modules/study-plan/plan-content';
import { generatePlan } from '../src/modules/study-plan/plan-generator';

const THAI = /[\u0E00-\u0E7F]/;
const root = join(import.meta.dirname, '..');
const jsonIn = (dir: string) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({ file, data: JSON.parse(readFileSync(join(root, dir, file), 'utf8')) }));

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}
const untranslated = (value: unknown) => strings(inEnglish(value)).filter((text) => THAI.test(text));
const tags = (text: string) => (text.match(/<\/?[a-z]+>/g) ?? []).sort();

describe('English texts', () => {
  it('cover every exam file, the study plan and the placement test', () => {
    for (const { file, data } of jsonIn('prisma/data')) expect({ file, left: untranslated(data) }).toEqual({ file, left: [] });
    expect(untranslated({ ...planContent })).toEqual([]);
    expect(untranslated(PLACEMENT_ITEMS)).toEqual([]);
  });

  it('have no Thai in them and keep the bold and italic marks', () => {
    for (const { data } of jsonIn('src/i18n/en'))
      for (const [thai, english] of Object.entries<string>(data)) {
        expect(english).not.toMatch(THAI);
        expect(english.trim()).not.toBe('');
        expect({ english, tags: tags(english) }).toEqual({ english, tags: tags(thai) });
      }
  });

  it('cover every task a plan can contain', () => {
    const tests = [1, 2, 3, 4, 5].map((n) => ({
      id: `t${n}`,
      slug: `full-${n}`,
      title: `Test ${n}`,
      module: 'academic' as const,
      sections: [1, 2, 3].map((s) => ({ id: `t${n}s${s}`, title: `Section ${s}`, sectionNumber: s })),
    }));
    for (const startLevel of CEFR_LEVELS) {
      const tasks = generatePlan(
        { startLevel, targetBand: 9, testModule: 'academic', dailyMinutes: 240, studyDays: [1, 2, 3, 4, 5, 6, 7], focusSkills: [] },
        { start: new Date('2026-12-25T00:00:00Z'), end: new Date('2027-12-24T00:00:00Z') },
        tests,
      );
      expect(untranslated(tasks)).toEqual([]);
    }
  });

  it('build plan titles from their parts and leave unknown text alone', () => {
    expect(toEnglish('ไวยากรณ์: A, an, the และคำนามพหูพจน์')).toBe('Grammar: A, an, the and plural nouns');
    expect(toEnglish('คำศัพท์ Health')).toBe('Vocabulary: Health');
    expect(toEnglish('สอบเสมือนจริง Test 3')).toBe('Mock exam: Test 3');
    expect(toEnglish('คำศัพท์ ของฉันเอง')).toBe('คำศัพท์ ของฉันเอง');
    expect(toEnglish('งานที่เขียนเอง')).toBe('งานที่เขียนเอง');
  });

  it('rebuild the joined explanation and keep dates', () => {
    const how = '<b>free</b> = free of charge';
    const think = '<b>five</b> (หรือ 5).';
    const at = new Date();
    expect(inEnglish({ teach: { how, think }, explanation: `${how} ${think}`, at })).toEqual({
      teach: { how, think: '<b>five</b> (or 5).' },
      explanation: `${how} <b>five</b> (or 5).`,
      at,
    });
  });
});

describe('X-Lang', () => {
  const english = { headers: { 'x-lang': 'en' } };
  const text = 'คำศัพท์ Health';

  it('changes the answer only for en, and never on admin routes', async () => {
    const app = new Elysia()
      .use(localizeResponses)
      .use(new Elysia().get('/api/x', () => ({ text })).get('/api/admin/x', () => ({ text })));
    const get = async (path: string, init?: RequestInit) =>
      ((await (await app.handle(new Request(`http://localhost${path}`, init))).json()) as { text: string }).text;
    expect(await get('/api/x')).toBe(text);
    expect(await get('/api/x', { headers: { 'x-lang': 'fr' } })).toBe(text);
    expect(await get('/api/x', english)).toBe('Vocabulary: Health');
    expect(await get('/api/admin/x', english)).toBe(text);
  });

  it('reaches the study plan of the real app', async () => {
    const app = createApp();
    const preview = async (headers: Record<string, string>) => {
      const response = await app.handle(
        new Request('http://localhost/api/study-plan/plan/preview', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ startLevel: 'B1', targetBand: 7, testModule: 'academic', months: 3, dailyMinutes: 60, studyDays: [1, 2, 3, 4, 5] }),
        }),
      );
      expect(response.status).toBe(200);
      return JSON.stringify(await response.json());
    };
    expect(await preview({})).toMatch(THAI);
    expect(await preview(english.headers)).not.toMatch(THAI);
  });
});
