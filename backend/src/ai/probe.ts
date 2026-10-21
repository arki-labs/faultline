import { SpanStatusCode, trace } from '@opentelemetry/api';

import { z } from '@arki/contracts';
import { attempt, isFailure } from '@arki/failure';

import type { AiSettings } from './settings';
import { env } from '../env';
import { AiProviderMissing } from './failures';
import { aiSettings } from './settings';

const tracer = trace.getTracer('@faultline/backend');

/** The part of Ollama's `GET /api/tags` answer the probe reads. */
const ollamaTagsSchema = z.object({ models: z.array(z.object({ name: z.string() })) });

const PROBE_TIMEOUT_MS = 2000;

/** `gemma4` and `gemma4:latest` name the same model. */
const sameModel = (installed: string, wanted: string) =>
  installed === wanted || installed === `${wanted}:latest` || `${installed}:latest` === wanted;

async function probeOllama(settings: AiSettings): Promise<AiSettings | AiProviderMissing> {
  const unreachable = () => AiProviderMissing({ ...settings, problem: 'unreachable' });
  const response = await attempt(
    () => fetch(new URL('/api/tags', env.OLLAMA_BASE_URL), { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }),
    unreachable,
  );
  if (isFailure(response)) return response;
  if (!response.ok) return unreachable();
  const tags = ollamaTagsSchema.safeParse(await attempt(() => response.json(), unreachable));
  if (!tags.success) return unreachable();
  const installed = tags.data.models.some(model => sameModel(model.name, settings.model));
  return installed ? settings : AiProviderMissing({ ...settings, problem: 'model_missing' });
}

/**
 * Is the configured provider usable right now? Ollama must answer and have
 * the model installed; OpenAI needs a key. `@arki/ai` has no such check yet
 * (lib-gaps #23), so the demo asks the provider itself.
 */
export function probeProvider(): Promise<AiSettings | AiProviderMissing> {
  const settings = aiSettings();
  return tracer.startActiveSpan(
    'ai.provider.probe',
    { attributes: { 'gen_ai.system': settings.provider, 'gen_ai.request.model': settings.model } },
    async span => {
      const result =
        settings.provider === 'ollama'
          ? await probeOllama(settings)
          : env.OPENAI_API_KEY
            ? settings
            : AiProviderMissing({ ...settings, problem: 'missing_key' });
      span.setAttribute('ai.ready', !isFailure(result));
      if (isFailure(result)) {
        span.setAttribute('failure.code', result.code);
        span.setStatus({ code: SpanStatusCode.ERROR, message: result.message });
      }
      span.end();
      return result;
    },
  );
}
