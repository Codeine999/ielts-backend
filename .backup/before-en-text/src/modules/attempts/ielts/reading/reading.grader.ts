import { objectiveGrader } from '../shared/objective.grader';

export const readingGrader = objectiveGrader('reading', (goal) => goal.targetReadingBand);
