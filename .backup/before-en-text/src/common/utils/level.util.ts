/*
 * Learner levels. XP is counted in hundredths so that 0.05 + 0.1 stays exact:
 * every 100 is one level, and everyone starts at level 1.
 */

interface Rates {
  fromLevel: number;
  /** Bonus when a full paper of all four skills has been done since the last bonus. */
  fullTest: number;
  /** A whole paper of one skill. */
  paper: number;
  /** A whole Reading paper. */
  reading: number;
  /** One part or task done on its own. */
  task: number;
}

/** Highest level first. The rate is the one of the level held when the work is handed in. */
export const LEVEL_RATES: Rates[] = [
  { fromLevel: 15, fullTest: 250, paper: 10, reading: 10, task: 5 },
  { fromLevel: 10, fullTest: 500, paper: 20, reading: 20, task: 10 },
  { fromLevel: 1, fullTest: 500, paper: 100, reading: 50, task: 15 },
];

export const FULL_TEST_SKILLS = ['reading', 'listening', 'writing', 'speaking'] as const;

export const levelOf = (xpHundredths: number) => 1 + Math.floor(xpHundredths / 100);

export const ratesFor = (xpHundredths: number) =>
  LEVEL_RATES.find((r) => levelOf(xpHundredths) >= r.fromLevel)!;

export interface FinishedWork {
  skill: (typeof FULL_TEST_SKILLS)[number];
  /** Every part of a full-length paper. */
  isFullPaper: boolean;
  /** Parts or tasks handed in. */
  parts: number;
}

/** XP for one handed-in attempt, and what is left of the running full test. */
export function earnXp(xpHundredths: number, done: readonly string[], work: FinishedWork) {
  const rates = ratesFor(xpHundredths);
  const paper = work.skill === 'reading' ? rates.reading : rates.paper;
  // Some parts of a paper are never worth more than the whole of it.
  let gained = work.isFullPaper ? paper : Math.min(rates.task * work.parts, paper);
  let fullTestSkills = FULL_TEST_SKILLS.filter((s) => done.includes(s) || (work.isFullPaper && s === work.skill));
  if (fullTestSkills.length === FULL_TEST_SKILLS.length) {
    gained += rates.fullTest;
    fullTestSkills = [];
  }
  return { gained, xpHundredths: xpHundredths + gained, fullTestSkills };
}

export function describeLevel(xpHundredths: number) {
  const level = levelOf(xpHundredths);
  return {
    level,
    xp: xpHundredths / 100,
    /** 0 to 1 */
    progress: (xpHundredths % 100) / 100,
    xpToNextLevel: (100 - (xpHundredths % 100)) / 100,
  };
}
