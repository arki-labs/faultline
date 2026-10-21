/**
 * Serve the fake Ollama (backend/src/ai/fake-ollama.ts) until killed.
 * Used by the e2e run: `bun scripts/fake-ollama.ts <port>`.
 */
import { startFakeOllama } from '../backend/src/ai/fake-ollama';

const port = Number(process.argv[2] ?? '3478');
const ollama = await startFakeOllama({ port });
console.log(`fake ollama on ${ollama.url}`);
