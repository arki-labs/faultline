/**
 * `bun run test:docs`: every ```ts from="path#region" block in docs/lessons
 * must equal that region of the source (the demo-bar rule, docs/arki/demos.md
 * § 7). `--write` refreshes the blocks instead.
 *
 * A region is the lines between `// #region <name>` and `// #endregion`, with
 * their common indent removed. The monorepo's checker
 * (tooling/library/src/doc-examples.ts) is private, so this is the same rule
 * in a few lines (lib-gaps #26).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const LESSONS = path.join(ROOT, 'docs', 'lessons');
const write = process.argv.includes('--write');
const FENCE = /^```(\w+) from="([^"#]+)#([^"]+)"\s*$/;

function region(source: string, name: string): string | undefined {
  const lines = source.split('\n');
  const start = lines.findIndex(line => line.trim() === `// #region ${name}`);
  const end = lines.findIndex((line, index) => index > start && line.trim().startsWith('// #endregion'));
  if (start === -1 || end === -1) return undefined;
  const body = lines.slice(start + 1, end);
  const indent = Math.min(...body.filter(line => line.trim()).map(line => /^ */.exec(line)?.[0].length ?? 0));
  return body.map(line => line.slice(indent)).join('\n');
}

let failures = 0;
for (const file of readdirSync(LESSONS).filter(name => name.endsWith('.md'))) {
  const full = path.join(LESSONS, file);
  const lines = readFileSync(full, 'utf8').split('\n');
  const out: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const match = FENCE.exec(lines[index] ?? '');
    out.push(lines[index] ?? '');
    if (!match) continue;
    const close = lines.findIndex((line, at) => at > index && line.startsWith('```'));
    const current = lines.slice(index + 1, close).join('\n');
    const [, , source = '', name = ''] = match;
    let expected: string | undefined;
    try {
      expected = region(readFileSync(path.join(ROOT, source), 'utf8'), name);
    } catch {
      expected = undefined;
    }
    if (expected === undefined) {
      console.error(`${file}:${index + 1}: ${source}#${name} not found`);
      failures++;
    } else if (expected.trimEnd() !== current.trimEnd()) {
      if (!write) {
        console.error(`${file}:${index + 1}: block differs from ${source}#${name} (run with --write)`);
        failures++;
      }
    }
    out.push(...(write && expected !== undefined ? expected.trimEnd().split('\n') : lines.slice(index + 1, close)));
    index = close - 1;
  }
  if (write) writeFileSync(full, out.join('\n'));
}
if (failures > 0) process.exit(1);
console.log('lessons: every from= block matches its source');
