# Faultline: concept

## What it is

Faultline is a small document-dispatch service with a chaos panel next to it. You send a document. A worker
mails it to the recipient (`@arki/mail`) and posts a signed webhook to a partner (`@arki/http`). The panel
breaks that on purpose: it kills the worker, sends the webhook twice, makes the partner busy or say no, makes
the job throw, makes the partner hang, makes the mail provider refuse the mail or lose its answer.

Below the panel you watch the recovery:

- the **journal timeline**: every change is an `@arki/journal` event, written by commands;
- the **backoff timeline**: each attempt, each `@arki/resilience` retry with its delay and its reason, each
  expired claim;
- **dot doctor**, live: `app.diagnostics` of the web app and of the worker;
- the **X-ray** rail: every request, journal command, query and AI call as spans.

## Why it exists

Recovery code is the code nobody sees work. Faultline makes the framework's failure rules visible:

- A returned failure is an answer; a thrown error is a fault. A backoff retries throws, and retries a
  returned failure only when `backoff(...).while(...)` names it (A-22, A-23). [Lesson 1](lessons/01-returned-failure-vs-thrown-error.md).
- A duplicate webhook is processed once, through a journal receipt, not a "seen" table.
  [Lesson 2](lessons/02-a-duplicate-webhook-is-processed-once.md).
- An uncertain mail is shown as uncertain and never resent blindly. A schedule asks the provider by the same
  idempotency key, and only then knows.
- A killed worker loses nothing: the queue's claim expires and the next worker runs the job again. A stopped
  worker drains: it finishes the job in flight first.

AI helps explain, it never decides. The incident page asks a model to explain a dispatch and to draft its
timeline from the journal. Code checks the answer's shape (Zod) and its facts (every entry must cite a real
journal event). The retries were decided by code long before.

## How it is built

| Process                                    | What                                                                                                                                            | Packages                                                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Web server (`web/`, TanStack Start)        | the console, oRPC, `/api/hooks/*` (worker reports, the partner endpoint, the fake mail provider), the worker supervisor, the reconcile schedule | `@arki/dot`, `@arki/db` (PGlite), `@arki/journal`, `@arki/http`, `@arki/schedule`, `@arki/lock`, `@arki/ai`, `@arki/failure` |
| Worker (`backend/src/worker/main.ts`, Bun) | the `documents.deliver` job on the runtime-local lane, its HTTP control API                                                                     | `@arki/dot`, `@arki/queue` (pg-boss on PGlite), `@arki/mail`, `@arki/http`, `@arki/resilience`, `@arki/lock`                 |

The worker is a real child process, so the panel can `SIGKILL` it. It keeps its queue in its own PGlite
folder; an `@arki/lock` file lock makes sure only one worker opens it. It tells the web server what happened
through `POST /api/hooks/worker/report`; each report is a journal command with its own idempotency key.

The partner endpoint and the mail provider stand for systems outside the app. They run inside the web server
only so the demo starts with one command. Fault injection lives only in demo code: the worker's webhook step,
the fake endpoints, and the job input that carries the chaos switches.

## Running in public

The demo also runs at a public URL. One worker serves every visitor there, so:

- **Worker controls are off in production.** Kill, stop and start are refused (`chaos.disabled`) unless
  `FAULTLINE_CHAOS=true`. A per-visitor worker was the cleaner idea, but each worker is a Bun process with its
  own PGlite folder; one per visitor is not simple, and not cheap. When the controls are on (default outside
  production), each visitor may use one every `CHAOS_CONTROL_WINDOW_MS` (3 s by default). The chaos switches
  on a send stay on: they only change that visitor's own dispatch.
- **Every read is scoped to the visitor.** A dispatch stores the visitor who sent it. The list, the dispatch
  page, the timeline, the partner inbox, the provider outbox and the incident tools filter by it. The shared
  worker's own events are visible to all.
- **Secrets.** `WORKER_SECRET` and `PARTNER_WEBHOOK_SECRET` have dev defaults so `bun dev` needs no setup.
  With `NODE_ENV=production` the server refuses to boot when either is missing or still the public default.
  The worker secret is compared in constant time.
- **The fake mail provider needs a key**, like a real one: the worker secret. A visitor cannot read or fill its
  outbox, and sees mail only through their own dispatches.
- **The X-ray hides raw errors outside development.** An exception keeps its type and loses its message and
  stack; an error status shows the failure code, or `unexpected_error`.
