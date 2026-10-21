import { createServer } from 'node:http';
import type { Server } from 'node:http';

import { z } from '@arki/contracts';

/**
 * A stand-in for Ollama's HTTP API, for tests and e2e runs: the AI step is
 * stubbed at the provider boundary, so `@arki/ai`, the schema check, the
 * X-ray event and everything above them run for real.
 *
 * It answers `GET /api/tags` (one model, `FAKE_MODEL`) and `POST /api/chat`.
 * The answer is picked from the JSON schema the caller sends as `format`:
 * an incident explanation, or a drafted timeline that cites the prompt's
 * first three events.
 */
export const FAKE_MODEL = 'fake-fault:1b';
/** A prompt that contains this gets a timeline that cites no real event, so the code rejects it. */
export const INVALID_MARKER = 'INVALID';

const chatRequestSchema = z.object({
  model: z.string(),
  messages: z.array(z.object({ role: z.string(), content: z.string() })),
  format: z.object({ properties: z.record(z.string(), z.unknown()) }).optional(),
});

const EXPLANATION = {
  summary: 'The worker was killed while it held the delivery job. The queue gave the job to the next worker.',
  likelyCause: 'The worker process ended mid-job, so its claim on the job expired.',
  whatTheCodeDid: ['The journal marked the first claim as expired.', 'The second attempt delivered the document.'],
} as const;

/** The seqs the prompt cites, so the fake timeline only cites real events. */
function citedSeqs(prompt: string): number[] {
  return [...prompt.matchAll(/^#(\d+) /gm)].map(match => Number(match[1]));
}

function answerFor(raw: string): unknown {
  const request = chatRequestSchema.parse(JSON.parse(raw));
  const fields = Object.keys(request.format?.properties ?? {});
  const prompt = request.messages.map(message => message.content).join('\n');
  if (fields.includes('entries')) {
    const seqs = prompt.includes(INVALID_MARKER) ? [99_999] : citedSeqs(prompt).slice(0, 3);
    return {
      entries: seqs.map((seq, index) => ({ seq, title: `Step ${index + 1}`, detail: `Journal event #${seq}.` })),
    };
  }
  return EXPLANATION;
}

function chatResponse(model: string, content: unknown) {
  return {
    model,
    created_at: new Date().toISOString(),
    message: { role: 'assistant', content: JSON.stringify(content) },
    done: true,
    done_reason: 'stop',
    prompt_eval_count: 120,
    eval_count: 80,
    total_duration: 1,
  };
}

export type FakeOllama = { readonly url: string; close(): Promise<void> };

export function startFakeOllama(options: { port: number; host?: string }): Promise<FakeOllama> {
  const host = options.host ?? '127.0.0.1';
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'GET' && request.url === '/api/tags') {
        response.end(JSON.stringify({ models: [{ name: FAKE_MODEL }] }));
        return;
      }
      if (request.method === 'POST' && request.url === '/api/chat') {
        const raw = Buffer.concat(chunks).toString('utf8');
        response.end(JSON.stringify(chatResponse(FAKE_MODEL, answerFor(raw))));
        return;
      }
      response.statusCode = 404;
      response.end(JSON.stringify({ error: 'not found' }));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, host, () => {
      resolve({
        url: `http://${host}:${options.port}`,
        close: () =>
          new Promise<void>(done => {
            server.close(() => {
              done();
            });
          }),
      });
    });
  });
}
