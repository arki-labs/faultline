# Faultline

A document-dispatch service with a chaos panel beside it. Send a document; a worker mails it and posts a
signed webhook to a partner. Then break it on purpose: kill the worker, send the webhook twice, make the mail
uncertain. Watch the journal, the backoff and `dot doctor` put it back. An `@arki` demo.

## Run it

```sh
bun install && bun dev
```

Open <http://localhost:3500>. The web server starts the worker for you. `bun run reset` returns everything to
the seed (no dispatches, an empty journal, an empty queue); stop `bun dev` first.

Needs Bun 1.3 or newer and Node 22.12 or newer. While `@arki/ai`, `@arki/queue` and `@arki/schedule` are
unreleased, the demo runs in link mode inside the arki monorepo (`bun run arki:link`; see `arki.deps.json`).

## Services

| Service                                       | Needed?        | What for                                                                                                                                                                                             |
| --------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web server (`bun dev`, port 3500)             | yes            | console, oRPC, `/api/hooks/*`, the worker supervisor                                                                                                                                                 |
| Worker (spawned by the web server, port 3510) | yes, automatic | the delivery job on `@arki/queue` runtime-local (pg-boss on PGlite)                                                                                                                                  |
| PGlite                                        | yes, embedded  | `web/.local/db` (web), `web/.local/queue` (worker). No Postgres, no Redis, no Docker                                                                                                                 |
| Ollama with `gemma4:latest`                   | only for J5    | explain an incident. Start it with `ollama serve` and `ollama pull gemma4:latest`; the incident page shows its status and waits until it is ready. Or set `LLM_PROVIDER=openai` and `OPENAI_API_KEY` |

The partner endpoint and the mail provider are simulated inside the web server.

## Commands

| Command                                                             | What it does                                                           |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `bun dev`                                                           | the web server on :3500, which starts the worker                       |
| `bun run worker`                                                    | the worker alone (normally the web server starts it)                   |
| `bun run reset`                                                     | back to the seed                                                       |
| `bun run typecheck`, `lint`, `test`, `test:docs`, `format`, `build` | the gates                                                              |
| `bun run e2e`                                                       | builds, then runs the five journeys in Playwright on ports 3571–3579   |
| `bun run journeys:capture`                                          | rewrites the `dot explain` / `dot doctor` captures in `docs/journeys/` |

## Read next

- [Concept](docs/concept.md): what it shows and how it is built, and how it runs safely in public.
- [Journeys](docs/journeys.md): the five journeys, each with a failure case.
- Lessons: [a returned failure vs a thrown error](docs/lessons/01-returned-failure-vs-thrown-error.md),
  [a duplicate webhook is processed once](docs/lessons/02-a-duplicate-webhook-is-processed-once.md).
- [Gaps found in `@arki`](docs/lib-gaps.md), [deploy on Coolify](docs/deploy.md), [screens](docs/design/sitemap.md).

## Showcase

Faultline breaks its own delivery so you can watch it recover. Kill the worker mid-job and the job comes back
on the next worker, after its claim expires: `@arki/queue` on PGlite, no Redis. Send the same signed webhook
twice and the partner acts once, because the `webhook-id` is an `@arki/journal` idempotency key. Lose the mail
provider's answer and the mail is marked uncertain, never resent blindly, until an `@arki/schedule` job asks the
provider and knows. Every retry on screen is an `@arki/resilience` backoff deciding by one rule: a throw is a
fault and is retried, a returned failure is an answer and is retried only when `while(...)` names it. A model
can explain the incident afterwards, but code made every decision first.
