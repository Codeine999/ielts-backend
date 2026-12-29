import OpenAI from 'openai';
import { z } from 'zod';
import { LlmException, type LlmAdapter, type LlmObjectRequest, type LlmRequest, type LlmResult } from './llm.adapter';

export interface OpenRouterOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

type ResponseFormat = OpenAI.ChatCompletionCreateParams['response_format'];
/** OpenRouter's own addition to the OpenAI request: only use hosts that honour every parameter sent. */
type ChatParams = OpenAI.ChatCompletionCreateParamsNonStreaming & { provider?: { require_parameters: boolean } };

/** OpenRouter speaks the OpenAI protocol, so the OpenAI SDK works with only another address and key. */
export class OpenRouterAdapter implements LlmAdapter {
  private readonly client: OpenAI;

  constructor(private readonly options: OpenRouterOptions) {
    this.client = new OpenAI({
      apiKey: options.apiKey,
      baseURL: options.baseUrl,
      timeout: options.timeoutMs,
      // Rate limits, timeouts and server errors
      maxRetries: 1,
    });
  }

  generateText(request: LlmRequest) {
    return this.complete(request);
  }

  async generateObject<T>({ name, schema, ...request }: LlmObjectRequest<T>): Promise<LlmResult<T>> {
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
    const answer = await this.complete(request, {
      type: 'json_schema',
      json_schema: { name, strict: true, schema: jsonSchema },
    });
    const parsed = schema.safeParse(parseJson(answer.data));
    if (!parsed.success) {
      // Paths only: the answer can quote what a user wrote
      const paths = parsed.error.issues.map((issue) => issue.path.join('.') || '(root)');
      console.error(`[LLM] ${answer.model} answered "${name}" in the wrong shape at: ${paths.join(', ')}`);
      throw new LlmException();
    }
    return { ...answer, data: parsed.data };
  }

  private async complete(request: LlmRequest, format?: ResponseFormat): Promise<LlmResult<string>> {
    const params: ChatParams = {
      model: request.model ?? this.options.model,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user },
      ],
      ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
      ...(format ? { response_format: format, provider: { require_parameters: true } } : {}),
    };

    let completion: OpenAI.ChatCompletion;
    try {
      completion = await this.client.chat.completions.create(params);
    } catch (error) {
      if (!(error instanceof OpenAI.APIError)) throw error;
      console.error(`[LLM] ${params.model} failed: ${error.status ?? error.name} ${error.message}`);
      if (error instanceof OpenAI.APIConnectionTimeoutError) {
        throw new LlmException('The language model took too long, try again', 'LLM_TIMEOUT', 504);
      }
      throw new LlmException();
    }

    // OpenRouter reports a failure of the host behind it with status 200 and no choices
    const choice = completion.choices?.[0];
    const text = choice?.message?.content;
    if (!text || choice.finish_reason !== 'stop') {
      console.error(`[LLM] ${params.model} gave no complete answer: ${choice?.finish_reason ?? 'no choices'}`);
      throw new LlmException();
    }
    return {
      data: text,
      model: completion.model,
      usage: {
        inputTokens: completion.usage?.prompt_tokens ?? 0,
        outputTokens: completion.usage?.completion_tokens ?? 0,
      },
    };
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
