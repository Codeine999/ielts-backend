import { z } from 'zod';
import { ModuleSchema, SkillSchema } from '../../../common/schemas/ielts.schema';
import { booleanString } from '../../../common/utils/zod.util';

export const FormatSchema = z.enum(['full_test', 'single_section']);

export const DifficultySchema = z.enum(['easy', 'medium', 'hard']);

export const QuestionGroupKindSchema = z.enum(['tfng', 'match', 'mcq', 'input', 'essay', 'speaking_prompt']);

export const ListTestsQuerySchema = z.object({
  skill: SkillSchema.optional(),
  module: ModuleSchema.optional(),
  exactModule: booleanString().optional(),
  format: FormatSchema.optional(),
  difficulty: DifficultySchema.optional(),
  questionType: z.string().optional(),
  isPremium: booleanString().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListTestsQuery = z.infer<typeof ListTestsQuerySchema>;

export const AdminListTestsQuerySchema = z.object({
  skill: SkillSchema.optional(),
  module: ModuleSchema.optional(),
  format: FormatSchema.optional(),
  difficulty: DifficultySchema.optional(),
  isPublished: booleanString().optional(),
  isPremium: booleanString().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdminListTestsQuery = z.infer<typeof AdminListTestsQuerySchema>;

// ============================================================================
// ADMIN CRUD NESTED SCHEMAS (SUPPORTS READING, WRITING, LISTENING, SPEAKING)
// ============================================================================

export const ParagraphDtoSchema = z.object({
  id: z.string(),
  text: z.string().min(1),
});

export const SectionPassageInputSchema = z.object({
  passageOrder: z.int().min(0).optional(),
  title: z.string().min(1),
  note: z.string().nullable().optional(),
  paragraphs: z.array(ParagraphDtoSchema),
});

export const EvidenceInputSchema = z.object({
  text: z.int().min(0),
  paragraph: z.int().min(0),
  quote: z.string(),
});

export const TeachInputSchema = z.object({
  evidence: EvidenceInputSchema.nullable(),
  how: z.string(),
  think: z.string(),
  tech: z.string().optional(),
  trap: z.object({
      answer: z.string(),
      why: z.string(),
    }).optional(),
});

export const AnswerKeyInputSchema = z.object({
  accepted: z.array(z.string().min(1)).min(1),
  caseSensitive: z.boolean().optional(),
});

export const QuestionInputSchema = z.object({
  questionNumber: z.int().min(1),
  questionType: z.string().min(1).optional(),
  prompt: z.string().min(1),
  options: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
  answerKey: AnswerKeyInputSchema.optional(),
  answer: z.union([z.string().min(1), z.array(z.string().min(1))]).optional(),
  teach: TeachInputSchema.nullable().optional(),
  explanation: z.string().nullable().optional(),
});

export const QuestionGroupInputSchema = z.object({
  groupOrder: z.int().min(0).optional(),
  kind: QuestionGroupKindSchema,
  title: z.string().min(1),
  instruction: z.string().min(1),
  list: z.array(z.string()).optional(),
  options: z.array(z.string()).optional(),
  choices: z.array(z.string()).optional(),
  tech: z.string().nullable().optional(),
  questions: z.array(QuestionInputSchema),
});

export const SectionInputSchema = z.object({
  sectionNumber: z.int().min(1),
  partKey: z.string().nullable().optional(),
  title: z.string().min(1),
  subtitle: z.string().nullable().optional(),
  intro: z.string().nullable().optional(),
  durationSeconds: z.int().min(1).nullable().optional(),
  audioUrl: z.string().nullable().optional(),
  transcript: z.string().nullable().optional(),
  answerKey: z.record(z.string(), z.any()).optional(),
  content: z.record(z.string(), z.any()).optional(),
  passages: z.array(SectionPassageInputSchema).optional(),
  questionGroups: z.array(QuestionGroupInputSchema).optional(),
  questions: z.array(QuestionInputSchema).optional(),
});

export const CreateTestDtoSchema = z.object({
  slug: z.string().min(2).max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(2).max(255),
  description: z.string().nullable().optional(),
  skill: SkillSchema,
  module: ModuleSchema,
  moduleLabel: z.string().nullable().optional(),
  format: FormatSchema,
  difficulty: DifficultySchema.optional(),
  durationSeconds: z.int().min(60),
  isPremium: z.boolean().optional(),
  isPublished: z.boolean().optional(),
  sections: z.array(SectionInputSchema).min(1),
});

export type CreateTestDto = z.infer<typeof CreateTestDtoSchema>;

export const UpdateTestDtoSchema = CreateTestDtoSchema;
export type UpdateTestDto = z.infer<typeof UpdateTestDtoSchema>;

export const PatchTestMetadataDtoSchema = z.object({
  slug: z.string().min(2).max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  title: z.string().min(2).max(255).optional(),
  description: z.string().nullable().optional(),
  skill: SkillSchema.optional(),
  module: ModuleSchema.optional(),
  moduleLabel: z.string().nullable().optional(),
  format: FormatSchema.optional(),
  difficulty: DifficultySchema.optional(),
  durationSeconds: z.int().min(60).optional(),
  isPremium: z.boolean().optional(),
  isPublished: z.boolean().optional(),
});

export type PatchTestMetadataDto = z.infer<typeof PatchTestMetadataDtoSchema>;

// ============================================================================
// IELTS-WEB READING TEST IMPORT SCHEMA (COMPATIBLE WITH /document/mine/ielts-web)
// ============================================================================

export const IeltsWebQuestionSchema = z.object({
  n: z.int().min(1),
  text: z.string().min(1),
  answer: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  options: z.array(z.string()).optional(),
  teach: TeachInputSchema.optional(),
});

export const IeltsWebQuestionSectionSchema = z.object({
  type: z.enum(['tfng', 'match', 'mcq', 'input']),
  title: z.string().min(1),
  instruction: z.string().min(1),
  list: z.array(z.string()).optional(),
  options: z.array(z.string()).optional(),
  choices: z.array(z.string()).optional(),
  tech: z.string().optional(),
  questions: z.array(IeltsWebQuestionSchema).min(1),
});

export const IeltsWebPartSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string(),
  intro: z.string().optional(),
  texts: z.array(z.object({
      title: z.string().min(1),
      note: z.string().optional(),
      paragraphs: z.array(ParagraphDtoSchema).min(1),
    })).min(1),
  sections: z.array(IeltsWebQuestionSectionSchema).min(1),
});

export const ImportIeltsWebReadingDtoSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['full', 'passage']),
  title: z.string().min(1),
  module: z.string().min(1),
  minutes: z.int().min(1),
  parts: z.array(IeltsWebPartSchema).min(1),
  ieltsModuleOverride: ModuleSchema.optional(),
  difficulty: DifficultySchema.optional(),
  isPremium: z.boolean().optional(),
  isPublished: z.boolean().optional(),
  validateEvidence: z.boolean().optional(),
});

export type ImportIeltsWebReadingDto = z.infer<typeof ImportIeltsWebReadingDtoSchema>;
