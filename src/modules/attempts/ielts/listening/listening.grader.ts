import { objectiveGrader } from '../shared/objective.grader';
import type { SkillGrader } from '../shared/skill-grader';

export const listeningGrader: SkillGrader = {
  ...objectiveGrader('listening', (goal) => goal.targetListeningBand),
  /** The scripts are only shown once the answers are in. */
  review: (sections) => ({
    listeningTranscripts: sections.map((sec) => ({
      sectionId: sec.id,
      sectionNumber: sec.sectionNumber,
      title: sec.title,
      transcript: sec.transcript,
    })),
  }),
};
