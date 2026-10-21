import type { AiProvider } from './providers';
import { env } from '../env';
import { DEFAULT_MODELS } from './providers';

export type AiSettings = { readonly provider: AiProvider; readonly model: string };

/** The provider and model every AI step uses, read from `LLM_PROVIDER` / `LLM_MODEL`. */
export function aiSettings(): AiSettings {
  const provider = env.LLM_PROVIDER;
  return { provider, model: env.LLM_MODEL ?? DEFAULT_MODELS[provider] };
}
