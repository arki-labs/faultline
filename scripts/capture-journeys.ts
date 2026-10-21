/**
 * `bun run journeys:capture`: write the `dot explain --json` and
 * `dot doctor --json` captures that docs/journeys.md links, one pair per
 * journey. The web app is one DOT composition, so the pairs only differ in
 * timings. (The worker is a second composition, `backend/src/worker/main.ts`;
 * its live diagnostics are on the console's doctor panel.) Doctor boots on an in-memory PGlite (NODE_ENV=test), so the dev
 * database is never touched.
 *
 * The `dot` bin is run with Bun: under Node it cannot import the `.ts` app
 * file (lib-gaps #25).
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const DOT = path.join(ROOT, 'node_modules', '.bin', 'dot');
const JOURNEYS = ['j1', 'j2', 'j3', 'j4', 'j5'] as const;

function dot(command: 'explain' | 'doctor'): string {
  const result = spawnSync('bun', [DOT, command, '--app', './src/app.ts', '--json'], {
    cwd: BACKEND,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', WORKER_AUTOSTART: 'false' },
  });
  if (result.status !== 0) throw new Error(`dot ${command} failed:\n${result.stdout}\n${result.stderr}`);
  const envelope: unknown = JSON.parse(result.stdout);
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

for (const journey of JOURNEYS) {
  for (const command of ['explain', 'doctor'] as const) {
    const file = path.join(ROOT, 'docs', 'journeys', `${journey}.${command}.json`);
    writeFileSync(file, dot(command));
    console.log(`wrote ${path.relative(ROOT, file)}`);
  }
}
