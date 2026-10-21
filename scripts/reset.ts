/**
 * `bun run reset`: put the demo back to its seed.
 *
 * The seed is empty: no dispatches, an empty journal, an empty queue. Reset
 * deletes the web server's database, the worker's queue folder and the lock
 * folder (each one `web/.local/…`, or the env override resolved from `web/`).
 * The next `bun dev` migrates them again. Refuses while the dev server or its
 * worker is listening, because PGlite allows one process per folder.
 */
import { existsSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORTS = { 'dev server': 3500, worker: Number(process.env.WORKER_PORT ?? '3510') } as const;
const folders = [
  process.env.PGLITE_DATA_DIR ?? '.local/db',
  process.env.QUEUE_DATA_DIR ?? '.local/queue',
  process.env.LOCK_DIR ?? '.local/locks',
].map(folder => path.resolve(ROOT, 'web', folder));

function listening(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });
}

for (const [name, port] of Object.entries(PORTS)) {
  if (await listening(port)) {
    console.error(`The ${name} is running on :${port}. Stop it first, then run \`bun run reset\` again.`);
    process.exit(1);
  }
}

for (const folder of folders) {
  if (!existsSync(folder)) continue;
  rmSync(folder, { recursive: true, force: true });
  console.log(`Removed ${path.relative(ROOT, folder)}.`);
}
console.log('Back to the seed: no dispatches, an empty journal, an empty queue. The next `bun dev` migrates again.');
