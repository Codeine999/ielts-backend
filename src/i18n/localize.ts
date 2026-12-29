import { Elysia } from 'elysia';
import fourDayWeek from './en/four-day-week.json';
import full1 from './en/full-1.json';
import full2 from './en/full-2.json';
import full3 from './en/full-3.json';
import full4 from './en/full-4.json';
import full5 from './en/full-5.json';
import full6 from './en/full-6.json';
import full7 from './en/full-7.json';
import full8 from './en/full-8.json';
import full9 from './en/full-9.json';
import listening1 from './en/listening-1.json';
import placement from './en/placement.json';
import plan from './en/plan.json';
import urbanAllotment from './en/urban-allotment.json';

/** Languages the web app can ask for with the X-Lang header. Everything is stored in Thai. */
export type Lang = 'th' | 'en';
export const LANG_HEADER = 'x-lang';

export const langOf = (headers: Headers): Lang => (headers.get(LANG_HEADER) === 'en' ? 'en' : 'th');

/**
 * English for every Thai text that learners see: src/i18n/en/<test slug>.json for the answer
 * explanations, plan.json and placement.json. The Thai text itself is the key, so the database
 * needs no change, plans and results saved earlier are covered, and a text without a translation
 * is simply shown in Thai.
 */
// Imported one by one, not read from the folder: a serverless build only packs what is imported.
// A new file in en/ needs its line here; test/localize-files.test.ts fails until it has one.
const ENGLISH = new Map<string, string>(
  [
    fourDayWeek,
    full1,
    full2,
    full3,
    full4,
    full5,
    full6,
    full7,
    full8,
    full9,
    listening1,
    placement,
    plan,
    urbanAllotment,
  ].flatMap((file) => Object.entries<string>(file)),
);

/** Titles the plan generator builds from a fixed start and a lesson, topic or test name. */
const TITLE_STARTS = [
  ['ไวยากรณ์: ', 'Grammar: '],
  ['คำศัพท์ ', 'Vocabulary: '],
  ['เทคนิค ', 'Technique: '],
  ['สอบเสมือนจริง ', 'Mock exam: '],
] as const;

const THAI = /[\u0E00-\u0E7F]/;

export function toEnglish(text: string): string {
  if (!THAI.test(text)) return text;
  const known = ENGLISH.get(text);
  if (known !== undefined) return known;
  const start = TITLE_STARTS.find(([thai]) => text.startsWith(thai));
  if (!start) return text;
  const rest = toEnglish(text.slice(start[0].length));
  return THAI.test(rest) ? text : start[1] + rest;
}

type Teach = { how: string; think: string };
const explain = ({ how, think }: Teach) => `${how} ${think}`.trim();

/** A copy of a response with its known Thai texts in English. */
export function inEnglish(value: unknown): unknown {
  if (typeof value === 'string') return toEnglish(value);
  if (Array.isArray(value)) return value.map(inEnglish);
  // Dates and other class instances stay as they are
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const copy = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inEnglish(item)]));
  // The import joins `teach` into one text (see tests.mapper.ts)
  const { teach, explanation } = value as { teach?: Teach | null; explanation?: string | null };
  if (teach && explanation && explanation === explain(teach)) copy.explanation = explain(copy.teach as Teach);
  return copy;
}

/** Answers in the language of X-Lang. Admin routes keep the stored text, because it is sent back to be saved. */
export const localizeResponses = new Elysia({ name: 'localize-responses' }).onAfterHandle(
  { as: 'global' },
  ({ request, response }) => {
    if (langOf(request.headers) !== 'en' || new URL(request.url).pathname.startsWith('/api/admin/')) return;
    return inEnglish(response);
  },
);
