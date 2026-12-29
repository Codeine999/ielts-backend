import type { z } from 'zod';
import type { IeltsSkill } from '../../../generated/prisma/client';
import type { CreateTestDto } from '../../tests/dto/tests.dto';
import type { FullTestGraph } from '../../tests/tests.query';

/** Everything the system needs to know about the papers of one skill. */
export interface SkillContent<T = unknown> {
  skill: IeltsSkill;
  /** Shape of a content file. */
  schema: z.ZodType<T>;
  /** Content file to database. Throws BadRequestException when numbering, answers or evidence do not fit. */
  toTest(content: T): CreateTestDto;
  /** Database to content file. Without `withAnswers` it holds only what a candidate may see. */
  fromTest(test: FullTestGraph, withAnswers: boolean): unknown;
  /** Differences from the real exam. They are allowed, but the author should know. */
  review(content: T): string[];
}

/** Keeps the type of `T` inside one definition while the registry treats all of them alike. */
export const defineSkillContent = <T>(definition: SkillContent<T>) => definition as SkillContent;

export const expectCount = (what: string, actual: number, expected: number) =>
  actual === expected ? [] : [`${what}: ${actual}, the real exam has ${expected}`];

export const expectRange = (what: string, actual: number, min: number, max: number) =>
  actual >= min && actual <= max ? [] : [`${what}: ${actual}, the real exam has ${min}-${max}`];
