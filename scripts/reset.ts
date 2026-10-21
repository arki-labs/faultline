/**
 * `bun run reset`: put the demo back to its seed.
 *
 * Deletes the dev database folder (`web/.local/db`, or `PGLITE_DATA_DIR`
 * resolved from `web/`). The next start migrates and seeds it again: the
 * Fathom Goods catalog, no studio collections. Refuses while the dev server
 * is listening, because PGlite allows one process per folder.
 */
import { existsSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEV_PORT = 3500;
const dataDir = path.resolve(ROOT, 'web', process.env.PGLITE_DATA_DIR ?? '.local/db');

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

if (await listening(DEV_PORT)) {
  console.error(`The dev server is running on :${DEV_PORT}. Stop it first, then run \`bun run reset\` again.`);
  process.exit(1);
}

if (existsSync(dataDir)) {
  rmSync(dataDir, { recursive: true, force: true });
  console.log(`Removed ${path.relative(ROOT, dataDir)}. The next \`bun dev\` migrates and seeds it again.`);
} else {
  console.log(`Nothing to reset: ${path.relative(ROOT, dataDir)} does not exist. The next \`bun dev\` seeds it.`);
}
