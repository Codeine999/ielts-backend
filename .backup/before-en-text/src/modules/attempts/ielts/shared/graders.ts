import type { IeltsSkill } from '../../../../generated/prisma/client';
import { listeningGrader } from '../listening/listening.grader';
import { readingGrader } from '../reading/reading.grader';
import { speakingGrader } from '../speaking/speaking.grader';
import { writingGrader } from '../writing/writing.grader';
import type { SkillGrader } from './skill-grader';

export const GRADERS: Record<IeltsSkill, SkillGrader> = {
  reading: readingGrader,
  listening: listeningGrader,
  writing: writingGrader,
  speaking: speakingGrader,
};
