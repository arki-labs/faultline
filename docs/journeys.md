# Journeys

Five journeys. Each runs on a laptop with `bun dev` (port 3500), which also starts the worker. E2E runs them
against the built app (`bun run e2e`, ports 3571–3579) with the model stubbed at its HTTP boundary.

The `dot explain --json` and `dot doctor --json` captures are of the web app's DOT composition (written by
`bun run journeys:capture`). It is the same app in every journey, so the captures differ only in timings.

## J1 Duplicate webhook is processed once

**Setup:** `bun run reset`, then `bun dev`. Open the console.
**Steps:** tick **Deliver the webhook twice**, send.
**Expected:** the dispatch is `delivered`. Its journal shows `WebhookDelivered` twice; the second says
"answered from the receipt: processed once". The partner inbox has one entry. The X-ray shows two
`journal.receivePartnerEvent` spans under `POST /api/hooks/partner/webhooks`; the second has
`journal.replayed: true`.
**Failure case:** tick **Partner refuses** instead. The partner answers 422 (`partner.refused`). It is a
returned failure the backoff does not name, so there is one try, no retry, and the webhook is `refused`.
**Reset:** `bun run reset`.
**Captured:** `docs/journeys/j1.explain.json`, `docs/journeys/j1.doctor.json`.
**E2E:** `e2e/j1-duplicate-webhook.spec.ts`.

## J2 Uncertain delivery is shown as uncertain, not retried blindly

**Setup:** as J1.
**Steps:** tick **Mail uncertain**, send.
**Expected:** the provider stores the mail but answers after the transport's 1.5 s timeout, so `@arki/mail`
returns `MailUncertain`. The dispatch is `partial`, its mail `uncertain`, with one `MailUncertain` event and no
second send. Within 5 s the `mail.reconcile-uncertain` schedule asks the provider by the idempotency key
(`dispatch:<id>`), finds the mail, and records `MailReconciled {"found":true}`. The mail becomes `sent`. The
provider outbox holds it once.
**Failure case:** tick **Mail rejected**. The provider answers 422, `MailRejected` with `retryable: false`.
The mail is `rejected`, nothing is stored, nothing is retried.
**Reset:** `bun run reset`.
**Captured:** `docs/journeys/j2.explain.json`, `docs/journeys/j2.doctor.json`.
**E2E:** `e2e/j2-uncertain-mail.spec.ts`.

## J3 Worker kill, then job recovery

**Setup:** as J1. The worker panel says `running`.
**Steps:** tick **Slow job (4 s)**, send. While the row says `running`, press **Kill worker**, then **Start
worker**.
**Expected:** the worker state goes `killed`, then `running` with a new pid. The new worker waits for the dead
worker's lock lease (`@arki/lock` file store, 4 s), opens the queue folder, and pg-boss finds the claim older
than `expireInSeconds` (6 s). The job runs again: the dispatch is `delivered` with `attempts: 2`. The journal
shows `WorkerSignalled SIGKILL`, `WorkerExited`, `AttemptStarted` (attempt 1, old pid), `ClaimExpired`
(attempt 1), `AttemptStarted` (attempt 2, new pid), `AttemptFinished`. The mail and the webhook are not sent
twice: the provider dedupes on the idempotency key and the partner on the `webhook-id`.
**Failure case:** do not start the worker. The row stays `running` and the claim waits; nothing is lost. Send
another document now and it is `not_queued`, with the reason on the toast.
**Reset:** `bun run reset`.
**Captured:** `docs/journeys/j3.explain.json`, `docs/journeys/j3.doctor.json`.
**E2E:** `e2e/j3-worker-kill.spec.ts`.

## J4 Shutdown mid-run drains

**Setup:** as J1.
**Steps:** tick **Slow job (4 s)**, send. While the row says `running`, press **Stop worker**.
**Expected:** the supervisor sends SIGTERM. `hookSignals` stops the worker app in reverse order: the HTTP
server stops taking jobs, then pg-boss stops gracefully and waits for the job in flight. The dispatch is
`delivered` with `attempts: 1`, and only then the worker exits (`stopped`). No `ClaimExpired`.
**Failure case:** press **Kill worker** instead: that is J3.
**Reset:** `bun run reset`.
**Captured:** `docs/journeys/j4.explain.json`, `docs/journeys/j4.doctor.json`.
**E2E:** `e2e/j4-shutdown-drains.spec.ts`.

## J5 Explain an incident with AI

**Setup:** as J1, with a model: `ollama pull gemma4:latest` (or `LLM_PROVIDER=openai OPENAI_API_KEY=…`).
**Steps:** send with **Partner busy**, open the dispatch, press **Explain this incident**, then **Draft a
timeline**.
**Expected:** both run on the server through `@arki/ai`. The explanation shows a summary, a likely cause and
what the code did. The drafted timeline cites journal events by `seq`; an entry that cites an unknown event is
dropped by code. The X-ray shows `ai.provider.probe`, `ai.incident.explain` and an `ai.call` event with the
provider, model, tokens and cost.
**Failure case:** no provider. The incident page shows **Set up a provider** and no button that could invent
an answer.
**Reset:** `bun run reset`.
**Captured:** `docs/journeys/j5.explain.json`, `docs/journeys/j5.doctor.json`.
**E2E:** `e2e/j5-explain-incident.spec.ts` (fake model), `e2e/j5-provider-missing.spec.ts`, and
`e2e/j5-live.spec.ts` (real model, only with `E2E_LIVE_LLM=1`).
