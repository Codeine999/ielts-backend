import { env, type EnvConfig } from '../../config/env.config';
import type { LlmAdapter } from './llm.adapter';
import { OpenRouterAdapter } from './openrouter.adapter';

export * from './llm.adapter';

type LlmConfig = Pick<EnvConfig, 'LLM_API_KEY' | 'LLM_BASE_URL' | 'LLM_MODEL' | 'LLM_TIMEOUT_MS'>;

/** null when LLM_API_KEY is empty, so each feature decides what to do without a model. */
export function createLlm(config: LlmConfig = env): LlmAdapter | null {
  if (!config.LLM_API_KEY) return null;
  return new OpenRouterAdapter({
    apiKey: config.LLM_API_KEY,
    baseUrl: config.LLM_BASE_URL,
    model: config.LLM_MODEL,
    timeoutMs: config.LLM_TIMEOUT_MS,
  });
}
