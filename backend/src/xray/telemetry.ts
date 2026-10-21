import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

import type { XrayStore } from './store';
import { startAiTelemetry } from '../ai/telemetry';
import { env } from '../env';
import { APP_NAME } from '../info';
import { XraySpanProcessor } from './processor';
import { getXrayStore } from './store';

const REGISTERED_KEY = Symbol.for('faultline.xray.registered');
type TelemetryGlobal = typeof globalThis & { [REGISTERED_KEY]?: true };

/**
 * Register the OTel tracer provider that feeds the X-ray rail.
 *
 * Must run before the DOT app boots (DOT only depends on `@opentelemetry/api`
 * and emits nothing until a provider exists). Idempotent across Vite dev
 * reloads: the provider is global, so a second registration is a no-op.
 *
 * There is no exporter and no collector on purpose. Add an OTLP processor here
 * when the deployed demo should also ship traces to a backend.
 */
export function startXrayTelemetry(): XrayStore {
  const store = getXrayStore();
  const g = globalThis as TelemetryGlobal;
  if (g[REGISTERED_KEY]) return store;

  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: APP_NAME,
      [ATTR_SERVICE_VERSION]: env.APP_VERSION,
      'deployment.environment.name': env.NODE_ENV,
    }),
    spanProcessors: [new XraySpanProcessor(store, { exposeErrors: env.NODE_ENV === 'development' })],
  });
  provider.register({ contextManager: new AsyncLocalStorageContextManager() });
  startAiTelemetry();
  g[REGISTERED_KEY] = true;
  return store;
}
