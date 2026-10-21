# Deploy on Coolify

Status: **blocked**. A deploy must install `@arki/*` from npm (`bun run arki:npm`), and `@arki/ai`,
`@arki/queue` and `@arki/schedule` are not published yet (lib-gaps #8). Until they are, the demo runs in link
mode on a laptop only. The recipe below is what to use once `arki:npm` succeeds.

## Build pack

Use the Nixpacks build pack and set its install, build and start commands in Coolify:

| Step    | Command                                                          |
| ------- | ---------------------------------------------------------------- |
| Install | `bun run arki:npm` (installs the exact pins, then `bun install`) |
| Build   | `bun run build` (writes `web/.output`)                           |
| Start   | `cd web && node .output/server/index.mjs`                        |

The web server spawns the worker with `bun`, from the source tree (`WORKER_ENTRY`, default
`../backend/src/worker/main.ts` from `web/`). Keep the repository in the image (Nixpacks does) and Bun on the
`PATH`. `@arki/queue` ships TypeScript, so the worker needs Bun, not Node.

## Environment

| Variable                                        | Value                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                      | `production`                                                                                  |
| `PORT`                                          | `3000` (Coolify's default exposed port)                                                       |
| `WEB_ORIGIN`                                    | `http://127.0.0.1:3000`: where the worker reaches the web server                              |
| `WORKER_SECRET`                                 | secret, 16+ characters. The server refuses to boot without it, or with the dev default        |
| `PARTNER_WEBHOOK_SECRET`                        | secret, `whsec_` + base64 of 32 random bytes. Same rule                                       |
| `FAULTLINE_CHAOS`                               | leave unset (worker controls off for a public URL). `true` only for a private deploy          |
| `PGLITE_DATA_DIR`, `QUEUE_DATA_DIR`, `LOCK_DIR` | absolute paths on one persistent volume, for example `/data/db`, `/data/queue`, `/data/locks` |
| `LLM_PROVIDER`                                  | `openai` on a server without a GPU; `ollama` only with an Ollama service next to it           |
| `OPENAI_API_KEY`                                | secret, server only                                                                           |
| `OLLAMA_BASE_URL`                               | the Ollama service URL when `LLM_PROVIDER=ollama`                                             |

The worker's port (`WORKER_PORT`, 3510) stays inside the container. Do not expose it.

## Volume, reset, shutdown

Mount one volume for the three folders. To reset the public demo, stop the app, delete the folders and start
again. Coolify stops a container with SIGTERM: the web server stops its app, which drains the worker first.

## Health

`GET /` returns 200 once the app has started. The console's doctor panel shows both apps' diagnostics.
