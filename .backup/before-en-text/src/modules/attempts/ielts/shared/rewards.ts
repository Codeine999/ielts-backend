import type { IeltsModule, IeltsSkill, Prisma } from '../../../../generated/prisma/client';
import { earnXp } from '../../../../common/utils/level.util';
import type { AttemptWithDetails } from './attempt.types';

/** Every part of a full-length paper, not a single passage or a few parts of one. */
const isFullPaper = (attempt: AttemptWithDetails, parts: number) =>
  attempt.test.format === 'full_test' && parts === attempt.test.sections.length;

/**
 * Which set of scores a paper counts for. One sold for both modules (every Listening paper can be)
 * counts for the module the learner is preparing for.
 */
function scoreModule(test: { module: IeltsModule; moduleLabel: string | null }, preferred: IeltsModule) {
  const label = test.moduleLabel?.toLowerCase() ?? '';
  const shared = test.module === 'both' || (label.includes('academic') && label.includes('general'));
  const module = shared ? preferred : test.module;
  return module === 'general_training' ? 'general' : 'academic';
}

/** Keeps the learner's best band of this skill. Only a lower or missing one is overwritten. */
export async function recordBestBand(tx: Prisma.TransactionClient, attemptId: string) {
  const attempt = await tx.testAttempt.findUniqueOrThrow({
    where: { id: attemptId },
    select: {
      userId: true,
      skill: true,
      bandScore: true,
      selectedParts: true,
      sectionId: true,
      test: { select: { module: true, moduleLabel: true, format: true, _count: { select: { sections: true } } } },
    },
  });
  const { userId, skill, bandScore, test } = attempt;
  const parts = attempt.selectedParts.length || (attempt.sectionId ? 1 : test._count.sections);
  if (!userId || bandScore === null || test.format !== 'full_test' || parts !== test._count.sections) return;

  const profile = await tx.userProfile.upsert({ where: { userId }, update: {}, create: { userId } });
  const field = bandField(scoreModule(test, profile.testModule), skill);
  await tx.userProfile.updateMany({
    where: { userId, OR: [{ [field]: null }, { [field]: { lt: bandScore } }] },
    data: { [field]: bandScore },
  });
}

export const bandField = (module: 'academic' | 'general', skill: IeltsSkill) =>
  `${module}${(skill[0]!.toUpperCase() + skill.slice(1)) as Capitalize<IeltsSkill>}Band` as const;

/** XP for handing in an attempt. Call once, when it stops being open. */
export async function awardXp(tx: Prisma.TransactionClient, userId: string, attempt: AttemptWithDetails, parts: number) {
  await tx.userProfile.upsert({ where: { userId }, update: {}, create: { userId } });
  // Two attempts handed in together must not both count from the same total.
  await tx.$executeRaw`SELECT 1 FROM user_profiles WHERE user_id = ${userId}::uuid FOR UPDATE`;
  const profile = await tx.userProfile.findUniqueOrThrow({ where: { userId } });
  const { xpHundredths, fullTestSkills } = earnXp(profile.xpHundredths, profile.fullTestSkills, {
    skill: attempt.skill,
    isFullPaper: isFullPaper(attempt, parts),
    parts,
  });
  await tx.userProfile.update({ where: { userId }, data: { xpHundredths, fullTestSkills } });
}
