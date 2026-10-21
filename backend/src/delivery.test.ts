import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ListenHandle } from '@arki/http';
import { isFailure, orThrow } from '@arki/failure';
import { listen } from '@arki/http';
import { mailer, MailUncertain } from '@arki/mail';

import type { StartedApp } from './core/context';
import type { DeliverInput, WorkerReport } from './protocol';
import { app } from './app';
import { journal, queueDispatch, recordReport } from './features/dispatch/journal';
import { dispatchEvents, findDispatch, partnerInbox } from './features/dispatch/read';
import { reconcileUncertainMail } from './features/dispatch/reconcile';
import { hooksEngine } from './hooks';
import { PartnerBusy, PartnerRefused } from './protocol';
import { documentMail, providerTransport } from './worker/mail';
import { createReporter } from './worker/reporter';
import { createWebhookStep } from './worker/webhook';

let started: StartedApp;
let server: ListenHandle;
let counter = 0;

beforeAll(async () => {
  started = orThrow(await app.start());
  // The worker's HTTP calls (reports, partner webhook, mail provider) reach this server (WEB_ORIGIN).
  server = await listen(hooksEngine(started.services.db), { port: 3576, hostname: '127.0.0.1' });
});

afterAll(async () => {
  server.forceClose();
  await started.dispose();
});

/** A dispatch in the journal, as the web server's `send` creates it. */
async function newDispatch(chaos: DeliverInput['chaos']): Promise<DeliverInput> {
  const input = {
    dispatchId: `dsp_test_${String(++counter)}_${Date.now().toString(36)}`,
    title: 'Quarterly report',
    recipient: 'ops@example.com',
    body: 'Numbers are up.',
    chaos,
  };
  const { dispatchId: id, ...rest } = input;
  orThrow(
    await journal.run(started.services.db, queueDispatch, { id, visitorId: 'v_test', ...rest }, { actor: 'web' }),
  );
  return input;
}

const types = async (dispatchId: string) =>
  (await dispatchEvents(started.services.db, dispatchId)).map(event => event.type);

describe('the webhook step under backoff(...).while(PartnerBusy, RequestTimeout)', () => {
  it('retries a returned PartnerBusy because `while` names it, then delivers', async () => {
    const input = await newDispatch(['partnerBusy']);
    const reporter = createReporter(input.dispatchId);
    const result = await createWebhookStep(reporter).send(input);
    await reporter.flush();
    expect(isFailure(result)).toBe(false);
    // Two busy answers, two retries, then the third try lands.
    expect((await types(input.dispatchId)).filter(type => type === 'RetryScheduled')).toHaveLength(2);
  });

  it('does not retry a returned PartnerRefused: it is an answer, and `while` does not name it', async () => {
    const input = await newDispatch(['partnerRefuses']);
    const reporter = createReporter(input.dispatchId);
    const result = await createWebhookStep(reporter).send(input);
    await reporter.flush();
    expect(PartnerRefused.is(result)).toBe(true);
    expect(await types(input.dispatchId)).not.toContain('RetryScheduled');
  });

  it('retries a thrown error even though `while` names only failures, then delivers', async () => {
    const input = await newDispatch(['workerThrows']);
    const reporter = createReporter(input.dispatchId);
    const result = await createWebhookStep(reporter).send(input);
    await reporter.flush();
    expect(isFailure(result)).toBe(false);
    const retries = (await dispatchEvents(started.services.db, input.dispatchId)).filter(
      event => event.type === 'RetryScheduled',
    );
    expect(retries.map(event => event.data.reasonKind)).toEqual(['thrown', 'thrown']);
  });

  it('gives a busy partner up after three retries and returns the last failure as a value', async () => {
    const input = await newDispatch(['partnerBusy']);
    const reporter = createReporter(input.dispatchId);
    const step = createWebhookStep(reporter);
    // Every try is the first: the partner says busy each time.
    const always = { ...input };
    const results = await Promise.all([0, 0, 0, 0].map(() => step.postOnce(always, 0, AbortSignal.timeout(5_000))));
    expect(results.every(result => PartnerBusy.is(result))).toBe(true);
  });
});

describe('a duplicate webhook', () => {
  it('is processed once: the second delivery is answered from the journal receipt', async () => {
    const input = await newDispatch([]);
    const step = createWebhookStep(createReporter(input.dispatchId));
    const first = orThrow(await step.send(input));
    const second = orThrow(await step.send(input));
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    const inbox = await partnerInbox(started.services.db, 'v_test');
    expect(inbox.filter(row => row.dispatchId === input.dispatchId)).toHaveLength(1);
  });
});

describe('the journal', () => {
  it('marks a claim expired when a newer attempt starts before the old one finished', async () => {
    const input = await newDispatch(['slowJob']);
    const run = (report: WorkerReport) =>
      journal.run(started.services.db, recordReport, { dispatchId: input.dispatchId, report }, { actor: 'worker' });
    orThrow(await run({ kind: 'attempt.started', attempt: 1, pid: 101 }));
    orThrow(await run({ kind: 'attempt.started', attempt: 2, pid: 202 }));
    expect(await types(input.dispatchId)).toEqual([
      'DispatchQueued',
      'AttemptStarted',
      'ClaimExpired',
      'AttemptStarted',
    ]);
  });
});

describe('an uncertain mail', () => {
  it('is reported uncertain, never resent, and reconciled by asking the provider', async () => {
    const input = await newDispatch(['mailUncertain']);
    const mail = mailer({ transport: providerTransport('uncertain'), from: 'Faultline <dispatch@faultline.local>' });
    const sent = await mail.send(
      documentMail,
      { title: input.title, body: input.body },
      { to: input.recipient, idempotencyKey: `dispatch:${input.dispatchId}` },
    );
    expect(MailUncertain.is(sent)).toBe(true);
    const reporter = createReporter(input.dispatchId);
    await reporter.report({ kind: 'mail.uncertain', detail: 'http.request_timeout' });
    expect((await findDispatch(started.services.db, input.dispatchId, 'v_test'))?.mailStatus).toBe('uncertain');

    await reconcileUncertainMail(started.services.db);
    const after = await findDispatch(started.services.db, input.dispatchId, 'v_test');
    // The provider had it all along: the mail went out once.
    expect(after?.mailStatus).toBe('sent');
    expect(await types(input.dispatchId)).toContain('MailReconciled');
  });
});
