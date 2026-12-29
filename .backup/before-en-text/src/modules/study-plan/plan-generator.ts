import type { CefrLevel, IeltsModule, IeltsSkill, TaskType } from '../../generated/prisma/client';
import { getIsoWeekday } from '../../common/utils/timezone.util';
import { CEFR_LEVELS, startBand } from '../../common/utils/cefr.util';
import { planPhases, studyDates, type PlanPhase } from './plan-calculator';
import { DRILLS, GRAMMAR, MOCKS, PARAPHRASE, READING_TIPS, REVIEW, VOCABULARY, type Lesson } from './plan-content';

export interface PlanInput {
  startLevel: CefrLevel;
  targetBand: number;
  testModule: IeltsModule;
  dailyMinutes: number;
  studyDays: number[];
  focusSkills: IeltsSkill[];
}

export interface CatalogTest {
  id: string;
  slug: string;
  title: string;
  module: IeltsModule;
  sections: { id: string; title: string; sectionNumber: number }[];
}

export interface PlannedTask {
  scheduledDate: Date;
  sortOrder: number;
  phase: PlanPhase;
  title: string;
  description: string;
  taskType: TaskType;
  skill: IeltsSkill | null;
  estimatedMinutes: number;
  href: string | null;
  contentKey: string;
  targetTestId: string | null;
  targetSectionId: string | null;
}

type Draft = Omit<PlannedTask, 'scheduledDate' | 'sortOrder' | 'phase' | 'estimatedMinutes'>;
type Block = IeltsSkill | 'grammar';

const BLOCKS: Block[] = ['grammar', 'reading', 'listening', 'writing', 'speaking'];

/** How often each kind of block comes up, by phase. */
const WEIGHTS: Record<PlanPhase, Record<Block, number>> = {
  foundation: { grammar: 4, reading: 2, listening: 2, writing: 1, speaking: 1 },
  skills: { grammar: 1.5, reading: 2, listening: 2, writing: 2, speaking: 2 },
  technique: { grammar: 0.75, reading: 3, listening: 2, writing: 2, speaking: 1.5 },
  mock: { grammar: 0.25, reading: 2, listening: 2, writing: 2, speaking: 2 },
};

const MOCK_MINUTES = 60;
/** Full tests kept unseen until the mock exams. */
const RESERVED_TESTS = 3;

/** Goes through a list in order, starting over when it runs out. */
function cycle<T>(items: readonly T[], done = 0) {
  let index = done;
  return () => items[index++ % items.length]!;
}

const draft = (lesson: Lesson, taskType: TaskType, skill: IeltsSkill | null): Draft => ({
  title: lesson.title,
  description: lesson.description,
  taskType,
  skill,
  href: lesson.href ?? null,
  contentKey: lesson.key,
  targetTestId: null,
  targetSectionId: null,
});

function splitMinutes(total: number, count: number) {
  const each = Math.floor(total / count / 5) * 5;
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? total - each * (count - 1) : each));
}

/** Grammar from the current level up to the level of the target band. */
function grammarSyllabus({ startLevel, targetBand }: PlanInput) {
  const from = CEFR_LEVELS.indexOf(startLevel);
  const to = CEFR_LEVELS.findLastIndex((level) => (startBand(level) ?? 0) <= targetBand);
  return CEFR_LEVELS.slice(from, Math.max(from, to) + 1).flatMap((level) => GRAMMAR[level]);
}

function readingMaterial(tests: CatalogTest[], module: IeltsModule) {
  const own = (t: CatalogTest) => (t.module === module || t.module === 'both' ? 0 : 1);
  const sorted = [...tests].sort(
    (a, b) => own(a) - own(b) || a.slug.localeCompare(b.slug, 'en', { numeric: true }),
  );
  const full = sorted.filter((t) => t.sections.length > 1);
  const ownFull = full.filter((t) => own(t) === 0);
  const mocks = [...ownFull.slice(-RESERVED_TESTS), ...full.filter((t) => own(t) === 1).slice(-RESERVED_TESTS)].slice(
    0,
    RESERVED_TESTS,
  );
  const sections = sorted
    .filter((t) => !mocks.includes(t))
    .flatMap((test) => test.sections.map((section) => ({ test, section })))
    // General Training sections 1 and 2 are not Academic material, section 3 is close to it.
    .filter(({ test, section }) => module !== 'academic' || own(test) === 0 || section.sectionNumber === 3)
    .sort((a, b) => own(a.test) - own(b.test) || a.section.sectionNumber - b.section.sectionNumber);
  return { mocks, sections };
}

/**
 * Lays out every study day between `from` and `end`. Phases always run from the start of the plan,
 * so a replan in the middle carries on where the learner is instead of going back to the beginning.
 */
export function generatePlan(
  input: PlanInput,
  range: { start: Date; end: Date; from?: Date },
  tests: CatalogTest[],
  doneKeys: ReadonlySet<string> = new Set(),
): PlannedTask[] {
  const phases = planPhases(input.startLevel, range.start, range.end);
  const lastDayOfWeek = Math.max(...input.studyDays);
  const hasWeeklyReview = input.studyDays.length >= 3;

  const notDone = <T>(items: T[], key: (item: T) => string) => {
    const left = items.filter((item) => !doneKeys.has(key(item)));
    return left.length > 0 ? left : items;
  };
  const { mocks, sections } = readingMaterial(tests, input.testModule);
  const sectionKey = ({ test, section }: (typeof sections)[number]) => `reading:${test.slug}:${section.sectionNumber}`;
  const nextGrammar = cycle(notDone(grammarSyllabus(input), (l) => l.key));
  const nextVocabulary = cycle(notDone(VOCABULARY, (l) => l.key));
  const nextSection = cycle(notDone(sections, sectionKey));
  const nextMockTest = cycle(notDone(mocks, (t) => `mock:${t.slug}`));
  const nextMockSkill = cycle(['reading', 'listening', 'writing'] as const);
  const tips = READING_TIPS.filter((tip) => !doneKeys.has(tip.key));
  const drills = new Map<string, () => Lesson>();
  const nextDrill = (skill: Exclude<IeltsSkill, 'reading'>, phase: PlanPhase) => {
    const key = `${skill}:${phase}`;
    if (!drills.has(key)) drills.set(key, cycle(DRILLS[skill][phase]));
    return drills.get(key)!();
  };

  // Smooth weighted round robin: proportional over time without long runs of one skill.
  const credit = Object.fromEntries(BLOCKS.map((b) => [b, 0])) as Record<Block, number>;
  const pickBlock = (phase: PlanPhase, used: Set<Block>): Block => {
    for (const block of BLOCKS) {
      const focus = block !== 'grammar' && input.focusSkills.includes(block) ? 2 : 1;
      credit[block] += WEIGHTS[phase][block] * focus;
    }
    const free = BLOCKS.filter((block) => !used.has(block));
    const best = free.reduce((a, b) => (credit[b] > credit[a] ? b : a));
    credit[best] -= BLOCKS.reduce(
      (sum, b) => sum + WEIGHTS[phase][b] * (b !== 'grammar' && input.focusSkills.includes(b) ? 2 : 1),
      0,
    );
    used.add(best);
    return best;
  };

  let readingBlocks = 0;
  const readingDraft = (phase: PlanPhase): Draft => {
    // Techniques first, alternating with practice until all of them have been read.
    if (phase !== 'foundation' && tips.length > 0 && readingBlocks++ % 2 === 0)
      return draft(tips.shift()!, 'lesson', 'reading');
    if (sections.length === 0) return draft(REVIEW, 'review_mistakes', 'reading');
    const item = nextSection();
    const timed = phase === 'technique' || phase === 'mock';
    return {
      title: `${item.test.title}${item.test.sections.length > 1 ? ` · ${item.section.title}` : ''}`,
      description: timed
        ? 'จับเวลา 20 นาที แล้วเปิดเฉลยดูวิธีหาคำตอบของทุกข้อที่ผิด'
        : 'ยังไม่ต้องรีบ อ่านให้เข้าใจก่อนตอบ แล้วเปิดเฉลยดูวิธีหาคำตอบของข้อที่ผิด',
      taskType: 'single_section',
      skill: 'reading',
      href: `/reading-mock-test/${item.test.slug}`,
      contentKey: sectionKey(item),
      targetTestId: item.test.id,
      targetSectionId: item.section.id,
    };
  };

  const blockDraft = (block: Block, phase: PlanPhase): Draft => {
    if (block === 'grammar') {
      const lesson = nextGrammar();
      return { ...draft(lesson, 'lesson', null), title: `ไวยากรณ์: ${lesson.title}` };
    }
    return block === 'reading' ? readingDraft(phase) : draft(nextDrill(block, phase), 'custom', block);
  };

  const mockDraft = (): Draft => {
    const skill = nextMockSkill();
    if (skill !== 'reading' || mocks.length === 0) {
      const other = skill === 'reading' ? 'listening' : skill;
      return draft(MOCKS[other], 'mock_test', other);
    }
    const test = nextMockTest();
    return {
      title: `สอบเสมือนจริง ${test.title}`,
      description: 'ทำทั้งชุดใน 60 นาทีโดยไม่หยุดพัก แล้วจด band ที่ได้ไว้เทียบกับรอบก่อน',
      taskType: 'mock_test',
      skill: 'reading',
      href: `/reading-mock-test/${test.slug}`,
      contentKey: `mock:${test.slug}`,
      targetTestId: test.id,
      targetSectionId: null,
    };
  };

  return studyDates(range.from ?? range.start, range.end, input.studyDays).flatMap((date, dayIndex) => {
    const phase = phases.find((p) => date <= p.endDate)!.key;
    const isWeekEnd = getIsoWeekday(date) === lastDayOfWeek;
    const tasks: { draft: Draft; minutes: number }[] = [];
    let left = input.dailyMinutes;
    const add = (item: Draft, minutes: number) => {
      tasks.push({ draft: item, minutes });
      left -= minutes;
    };

    const isMockDay = isWeekEnd && left >= MOCK_MINUTES + 30 && (phase === 'technique' || phase === 'mock');
    if (isMockDay) {
      add(mockDraft(), MOCK_MINUTES);
      add(draft(REVIEW, 'review_mistakes', null), left > 65 ? 45 : left);
    } else {
      const vocabulary = dayIndex % 4 === 3 ? PARAPHRASE : nextVocabulary();
      add(draft(vocabulary, 'vocab_review', null), left < 45 ? 10 : 15);
    }

    if (left > 0) {
      const count = Math.min(5, Math.max(1, Math.round(left / 40)));
      const used = new Set<Block>();
      const minutes = splitMinutes(left, count);
      minutes.forEach((length, i) => {
        const isReview = !isMockDay && isWeekEnd && hasWeeklyReview && dayIndex > 1 && i === minutes.length - 1;
        add(isReview ? draft(REVIEW, 'review_mistakes', null) : blockDraft(pickBlock(phase, used), phase), length);
      });
    }
    return tasks.map((task, sortOrder) => ({
      ...task.draft,
      estimatedMinutes: task.minutes,
      scheduledDate: date,
      sortOrder,
      phase,
    }));
  });
}
