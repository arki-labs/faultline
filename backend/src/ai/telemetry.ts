import { trace } from '@opentelemetry/api';

import { calculateLLMCost, hasKnownPricing } from '@arki/ai';
import { registerTelemetry } from '@arki/ai/sdk';

const REGISTERED_KEY = Symbol.for('faultline.ai.telemetry');
type TelemetryGlobal = typeof globalThis & { [REGISTERED_KEY]?: true };

/** How the cost on an `ai.call` event was worked out. */
type CostBasis = 'local' | 'list-price' | 'default-rate';

function costOf(provider: string, model: string, input: number, output: number): { usd: number; basis: CostBasis } {
  // A model on this machine costs nothing per token. `@arki/ai` would price an
  // unknown model at its default rate (lib-gaps #24), so local is decided here.
  if (provider.startsWith('ollama')) return { usd: 0, basis: 'local' };
  return { usd: calculateLLMCost(model, input, output), basis: hasKnownPricing(model) ? 'list-price' : 'default-rate' };
}

// #region ai-call-event
/**
 * Report every model call to the X-ray rail as an `ai.call` event on the
 * active span: provider, model, token counts and cost.
 *
 * `@arki/ai` does not hand usage back to its caller and only emits spans when
 * an OTLP endpoint is configured (lib-gaps #22), so the demo registers an AI
 * SDK telemetry integration through `@arki/ai/sdk`. The `arki.package`
 * attribute is what files the event under `@arki/ai` in the rail.
 *
 * Attribute names avoid the word "token": the X-ray redactor drops any key
 * that contains it.
 */
export function startAiTelemetry(): void {
  const g = globalThis as TelemetryGlobal;
  if (g[REGISTERED_KEY]) return;
  registerTelemetry({
    onLanguageModelCallEnd(event) {
      const input = event.usage.inputTokens ?? 0;
      const output = event.usage.outputTokens ?? 0;
      const cost = costOf(event.provider, event.modelId, input, output);
      trace.getActiveSpan()?.addEvent('ai.call', {
        'arki.package': '@arki/ai',
        'gen_ai.system': event.provider,
        'gen_ai.request.model': event.modelId,
        'ai.usage.input': input,
        'ai.usage.output': output,
        'ai.cost.usd': cost.usd,
        'ai.cost.basis': cost.basis,
        'ai.finish_reason': event.finishReason,
        'ai.response_ms': Math.round(event.performance.responseTimeMs),
      });
    },
  });
  g[REGISTERED_KEY] = true;
}
// #endregion ai-call-event
