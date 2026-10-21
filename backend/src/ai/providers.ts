/**
 * The model providers the demo can call. Local first: `ollama` is the
 * default, `openai` is used only when `LLM_PROVIDER=openai` is set.
 */
export const AI_PROVIDERS = ['ollama', 'openai'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** Model used when `LLM_MODEL` is not set. `gemma4:latest` is small enough for a laptop. */
export const DEFAULT_MODELS = {
  ollama: 'gemma4:latest',
  openai: 'gpt-4o-mini',
} as const satisfies Record<AiProvider, string>;
