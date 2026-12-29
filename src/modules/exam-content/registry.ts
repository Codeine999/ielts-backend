import type { IeltsSkill } from '../../generated/prisma/client';
import type { SkillContent } from './core/skill-content';
import { listeningContent } from './listening/listening.content';
import { readingContent } from './reading/reading.content';
import { speakingContent } from './speaking/speaking.content';
import { writingContent } from './writing/writing.content';

/** The one list of skills. Endpoints, validation and the file importer all work from it. */
export const SKILL_CONTENT: Record<IeltsSkill, SkillContent> = {
  reading: readingContent,
  listening: listeningContent,
  writing: writingContent,
  speaking: speakingContent,
};
