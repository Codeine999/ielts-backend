import type { z } from 'zod';
import { HttpException } from '../../common/exceptions/http.exception';

export interface LlmRequest {
  /** Rules for the model. Never put text written by a user here. */
  system: string;
  /** The material to work on. */
  user: string;
  /** Overrides LLM_MODEL for this call, for a job that suits a cheaper or stronger model. */
  model?: string;
  maxTokens?: number;
}

export interface LlmObjectRequest<T> extends LlmRequest {
  /** Short name of the answer's shape: letters, digits, _ and - only. */
  name: string;
  /** The model is told to answer in this shape, and the answer is checked against it. */
  schema: z.ZodType<T>;
}

export interface LlmResult<T> {
  data: T;
  /** The model that answered. */
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

/** The only thing features know about language models. */
export interface LlmAdapter {
  generateText(request: LlmRequest): Promise<LlmResult<string>>;
  generateObject<T>(request: LlmObjectRequest<T>): Promise<LlmResult<T>>;
}

/** The model could not be reached or gave no usable answer. The cause is logged, not sent to clients. */
export class LlmException extends HttpException {
  constructor(message = 'The language model did not answer, try again', errorCode = 'LLM_FAILED', statusCode = 502) {
    super(statusCode, errorCode, message);
  }
}
