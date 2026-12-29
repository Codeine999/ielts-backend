import { z } from 'zod';

/** Vocabulary shared by every feature, so a new skill or level is added in one place. */
export const SkillSchema = z.enum(['reading', 'listening', 'writing', 'speaking']);
export const ModuleSchema = z.enum(['academic', 'general_training', 'both']);
export const CefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
