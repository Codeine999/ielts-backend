import type { z } from 'zod';
import { NotImplementedException } from '../../common/exceptions/http.exception';
import type { Lang } from '../../i18n/localize';
import type { LlmAdapter } from '../../infra/llm';
import { evaluateSpeakingSubmission, evaluateWritingSubmission } from '../../common/utils/rubric-grader.util';
import {
  SpeakingAssessmentSchema,
  SpeechAudioSchema,
  TranscriptionSchema,
  WritingAssessmentSchema,
  type SpeakingAssessment,
  type SpeechAudio,
  type Transcription,
  type WritingAssessment,
} from './assessment.schema';
import { createLlmWritingGrader } from './llm-writing-grader';

export interface WritingGradeInput {
  essayText: string;
  sectionNumber: number;
  /** What the candidate was asked to do: prompt, bullet points and chart data. */
  task?: unknown;
  /** Task requirements and model answer, see modules/exam-content/writing. */
  sectionAnswerKey?: unknown;
  /** Language to write the feedback in. Thai when left out. */
  lang?: Lang;
}

export interface SpeakingGradeInput {
  transcript: string;
  audioUrl?: string;
  audioDurationSeconds?: number;
  sectionAnswerKey?: unknown;
}

export interface ScriptLine {
  speaker: string;
  text: string;
}

/** The outside services the exam features rely on. Features only ever see this interface. */
export interface AiProviders {
  gradeWriting(input: WritingGradeInput): Promise<WritingAssessment>;
  gradeSpeaking(input: SpeakingGradeInput): Promise<SpeakingAssessment>;
  /** Speech to text, for Speaking recordings. */
  transcribe(input: { audioUrl: string }): Promise<Transcription>;
  /** Text to speech, for Listening scripts. */
  synthesize(input: { script: ScriptLine[] }): Promise<SpeechAudio>;
}

export type Capability = keyof AiProviders;

const notConnected = (capability: Capability) => async (): Promise<never> => {
  throw new NotImplementedException(`No provider is connected for "${capability}" yet`, { capability }, 'PROVIDER_NOT_CONNECTED');
};

/** Rule-based estimate from length, structure and connectors. It does not judge the writing itself. */
const heuristic: Pick<AiProviders, 'gradeWriting' | 'gradeSpeaking'> = {
  gradeWriting: async (input) => evaluateWritingSubmission(input),
  gradeSpeaking: async (input) => evaluateSpeakingSubmission(input),
};

/**
 * To connect a service: write a function for it in this folder and add it here. Nothing outside
 * this folder changes. Speaking still uses the estimate, with or without a model.
 */
const connect = (llm: LlmAdapter | null): Partial<AiProviders> => ({
  ...heuristic,
  ...(llm ? { gradeWriting: createLlmWritingGrader(llm) } : {}),
});

const checked =
  <Input, Output>(schema: z.ZodType<Output>, call: (input: Input) => Promise<unknown>) =>
  async (input: Input) =>
    schema.parse(await call(input));

export function createAiProviders(llm: LlmAdapter | null, overrides: Partial<AiProviders> = {}) {
  const connected = { ...connect(llm), ...overrides };
  const providers: AiProviders = {
    gradeWriting: checked(WritingAssessmentSchema, connected.gradeWriting ?? notConnected('gradeWriting')),
    gradeSpeaking: checked(SpeakingAssessmentSchema, connected.gradeSpeaking ?? notConnected('gradeSpeaking')),
    transcribe: checked(TranscriptionSchema, connected.transcribe ?? notConnected('transcribe')),
    synthesize: checked(SpeechAudioSchema, connected.synthesize ?? notConnected('synthesize')),
  };
  const state = (capability: Capability) => {
    const call = connected[capability];
    if (!call) return 'not_connected';
    return Object.values(heuristic).some((estimate) => estimate === call) ? 'rule_based' : 'connected';
  };
  return {
    ...providers,
    status: () => ({
      gradeWriting: state('gradeWriting'),
      gradeSpeaking: state('gradeSpeaking'),
      transcribe: state('transcribe'),
      synthesize: state('synthesize'),
    }),
  };
}

export type AiGateway = ReturnType<typeof createAiProviders>;
