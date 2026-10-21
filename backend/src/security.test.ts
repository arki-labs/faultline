import { context, ROOT_CONTEXT, SpanStatusCode } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import { createRouterClient } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { orThrow } from '@arki/failure';

import type { StartedApp } from './core/context';
import { appRouter, createRpcContext } from './api';
import { app } from './app';
import { DEV_PARTNER_WEBHOOK_SECRET, DEV_WORKER_SECRET, secretField } from './env';
import { ChaosDisabled, ChaosRateLimited, createChaosGate } from './features/workers/chaos-gate';
import { hooksEngine, sameSecret } from './hooks';
import { WORKER_SECRET_HEADER } from './protocol';
import { XraySpanProcessor } from './xray/processor';
import { XrayStore } from './xray/store';
import { withVisitor } from './xray/visitor';

let started: StartedApp;

beforeAll(async () => {
  started = orThrow(await app.start());
});

afterAll(async () => {
  await started.dispose();
});

const clientFor = (visitorId: string) =>
  createRouterClient(appRouter, { context: createRpcContext(started, { visitorId, headers: new Headers() }) });

describe('secrets', () => {
  // The repo is public, so its dev defaults are too: a production server must refuse them.
  const production = () => 'production';

  it('refuse a missing or default secret in production', () => {
    expect(secretField(DEV_WORKER_SECRET, production).safeParse(undefined).success).toBe(false);
    expect(secretField(DEV_WORKER_SECRET, production).safeParse(DEV_WORKER_SECRET).success).toBe(false);
    expect(secretField(DEV_PARTNER_WEBHOOK_SECRET, production).safeParse(DEV_PARTNER_WEBHOOK_SECRET).success).toBe(
      false,
    );
    expect(secretField(DEV_WORKER_SECRET, production).safeParse('a-real-secret-from-coolify').success).toBe(true);
  });

  it('keep the dev default outside production, so `bun dev` needs no setup', () => {
    expect(secretField(DEV_WORKER_SECRET, () => 'development').parse(undefined)).toBe(DEV_WORKER_SECRET);
  });

  it('compare the worker secret in constant time, and refuse a wrong one', async () => {
    expect(sameSecret(DEV_WORKER_SECRET, DEV_WORKER_SECRET)).toBe(true);
    expect(sameSecret('short', DEV_WORKER_SECRET)).toBe(false);
    const response = await hooksEngine(started.services.db).fetch(
      new Request('http://faultline.internal/api/hooks/worker/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json', [WORKER_SECRET_HEADER]: 'not-the-worker-secret' },
        body: JSON.stringify({
          reportId: crypto.randomUUID(),
          dispatchId: 'dsp_x',
          report: { kind: 'mail.sent', messageId: null },
        }),
      }),
    );
    expect(response.status).toBe(401);
  });
});

describe('the fake mail provider', () => {
  // It stands for a service with an API key: a visitor must not read or fill its outbox.
  const call = (path: string, init: RequestInit = {}) =>
    hooksEngine(started.services.db).fetch(new Request(`http://faultline.internal${path}`, init));

  it('refuses a lookup without the worker secret', async () => {
    expect((await call('/api/hooks/provider/mail/dispatch:dsp_x')).status).toBe(401);
    const wrong = await call('/api/hooks/provider/mail/dispatch:dsp_x', {
      headers: { [WORKER_SECRET_HEADER]: 'guess' },
    });
    expect(wrong.status).toBe(401);
  });

  it('refuses a send without the worker secret, and stores nothing', async () => {
    const response = await call('/api/hooks/provider/mail', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'dispatch:dsp_forged',
        [WORKER_SECRET_HEADER]: 'guess',
      },
      body: JSON.stringify({ from: 'x@example.com', to: 'y@example.com', subject: 'forged', text: 'forged' }),
    });
    expect(response.status).toBe(401);
    const lookup = await call('/api/hooks/provider/mail/dispatch:dsp_forged', {
      headers: { [WORKER_SECRET_HEADER]: DEV_WORKER_SECRET },
    });
    expect(await lookup.json()).toEqual({ found: false, id: null });
  });
});

describe('worker controls', () => {
  it('are closed when chaos is off: nobody can kill the shared worker', () => {
    const gate = createChaosGate({ enabled: false, windowMs: 5_000 });
    expect(ChaosDisabled.is(gate.check('v_a'))).toBe(true);
  });

  it('allow one control per visitor per window; one visitor does not use up another', () => {
    let now = 0;
    const gate = createChaosGate({ enabled: true, windowMs: 5_000, now: () => now });
    expect(gate.check('v_a')).toEqual({ allowed: true });
    expect(ChaosRateLimited.is(gate.check('v_a'))).toBe(true);
    expect(gate.check('v_b')).toEqual({ allowed: true });
    now = 5_000;
    expect(gate.check('v_a')).toEqual({ allowed: true });
  });

  it('rate-limit the kill procedure per visitor', async () => {
    const a = clientFor('v_gate_a');
    await expect(a.workers.kill()).rejects.toMatchObject({ code: 'worker.not_running' });
    await expect(a.workers.kill()).rejects.toMatchObject({ code: 'chaos.rate_limited' });
    await expect(clientFor('v_gate_b').workers.kill()).rejects.toMatchObject({ code: 'worker.not_running' });
  });
});

describe('dispatches', () => {
  it('are private: visitor B cannot list, open, trace or see the deliveries of A’s dispatch', async () => {
    const a = clientFor('v_owner_a');
    const b = clientFor('v_other_b');
    const sent = await a.dispatch.send({ title: 'A only', recipient: 'a@example.com', body: 'mine', chaos: [] });

    expect((await a.dispatch.list()).map(row => row.id)).toContain(sent.id);
    expect((await b.dispatch.list()).map(row => row.id)).not.toContain(sent.id);
    await expect(b.dispatch.get({ id: sent.id })).rejects.toMatchObject({ code: 'dispatch.not_found' });
    await expect(b.incidents.explain({ dispatchId: sent.id })).rejects.toMatchObject({ code: 'dispatch.not_found' });
    expect((await a.dispatch.timeline({})).some(event => event.entityId === sent.id)).toBe(true);
    expect((await b.dispatch.timeline({})).some(event => event.entityId === sent.id)).toBe(false);
  });
});

describe('the X-ray outside development', () => {
  const record = (exposeErrors: boolean, failureCode?: string) => {
    const store = new XrayStore();
    const provider = new BasicTracerProvider({ spanProcessors: [new XraySpanProcessor(store, { exposeErrors })] });
    const parent = withVisitor('v_x', () => context.active(), ROOT_CONTEXT);
    const span = provider.getTracer('test').startSpan('rpc.dispatch.send', {}, parent);
    if (failureCode) span.setAttribute('failure.code', failureCode);
    span.recordException(new Error('ENOENT: /srv/app/.local/db/secret.sql'));
    span.setStatus({ code: SpanStatusCode.ERROR, message: 'ENOENT: /srv/app/.local/db/secret.sql' });
    span.end();
    const [published] = store.snapshot('v_x');
    if (!published) throw new Error('no span published');
    return published;
  };

  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  });

  it('sends no stack trace and no raw message of an unexpected error', () => {
    const span = record(false);
    const exception = span.events.find(event => event.name === 'exception');
    expect(exception?.attributes['exception.stacktrace']).toBeUndefined();
    expect(exception?.attributes['exception.message']).toBe('Error');
    expect(span.statusMessage).toBe('unexpected_error');
    expect(JSON.stringify(span)).not.toContain('/srv/app');
  });

  it('shows the failure code of an expected failure', () => {
    expect(record(false, 'ai.generation_failed').statusMessage).toBe('ai.generation_failed');
  });

  it('keeps the details in development', () => {
    const span = record(true);
    expect(span.statusMessage).toContain('ENOENT');
  });
});
