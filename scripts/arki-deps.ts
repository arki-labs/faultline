/**
 * Switch every `@arki/*` dependency in this repo between two modes.
 *
 *   npm  — the exact published version pinned in `arki.deps.json` (no `^`, so
 *          every install gets the bytes the demo was checked against). What a
 *          real user installs; the only mode allowed at a phase gate and in
 *          production.
 *   link — Bun global links to the enclosing arki monorepo. Each package is
 *          registered with `bun link` (run from its folder) and referenced as
 *          `link:@arki/<name>`. Bun symlinks it without installing its
 *          dependencies; they resolve through the symlink into the monorepo's
 *          node_modules. The demo sees TypeScript source live.
 *
 *          Packages that must be a single instance per process (React, the
 *          OTel API) would otherwise exist twice: once in this repo, once in
 *          the monorepo. In link mode this script replaces the local copies
 *          with symlinks to the monorepo's, after checking the versions match.
 *
 * A third mode checks a release candidate without touching this repo:
 *
 *   candidate <dir> [<dir>...] — copy the demo to a fresh temp folder outside
 *          the monorepo, point every `@arki/*` package the candidates contain
 *          at its tarball (`file:`), keep the others at their exact pins, then
 *          install, typecheck, test and build. Extra dirs are other waves'
 *          candidates: the demo uses several waves at once. The first dir
 *          wins when two hold the same package. Prints one JSON report on
 *          stdout: `{ "steps": [{ "id", "ok", "detail" }] }`. The release
 *          tool (`bun release:arki demo-check`) reads it.
 *
 * Usage: bun scripts/arki-deps.ts link | npm | status | candidate <dir> [<dir>...]
 *
 * link and npm run `bun install` at the end. The script only rewrites
 * `@arki/*` entries that a workspace manifest already declares; it never adds
 * or removes dependencies.
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SpawnSyncReturns } from 'node:child_process';
import { z } from 'zod';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORKSPACES = ['backend', 'web'] as const;

/** Must be one instance per process; shared with the monorepo in link mode. */
const SINGLETONS = ['react', 'react-dom', 'scheduler', '@opentelemetry/api'] as const;

const depsFileSchema = z.object({
  linkRoot: z.string().min(1),
  packages: z.record(
    z.string().startsWith('@arki/'),
    z.object({ path: z.string().min(1), version: z.string().min(1).nullable() }),
  ),
});
type DepsFile = z.infer<typeof depsFileSchema>;

const manifestSchema = z.looseObject({
  name: z.string(),
  version: z.string().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

type Mode = 'link' | 'npm' | 'status' | 'candidate';

function parseMode(value: string | undefined): Mode {
  if (value === 'link' || value === 'npm' || value === 'status' || value === 'candidate') return value;
  throw new Error(
    `Usage: bun scripts/arki-deps.ts link | npm | status | candidate <dir> [<dir>...] (got "${value ?? ''}")`,
  );
}

function readJson<T>(file: string, schema: z.ZodType<T>): T {
  return schema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed in ${cwd}`);
}

/** `bun link` inside the package folder registers it under its package.json name. */
function registerGlobalLink(name: string, deps: DepsFile): void {
  const entry = deps.packages[name];
  if (!entry) return;
  const dir = path.resolve(ROOT, deps.linkRoot, entry.path);
  if (!existsSync(path.join(dir, 'package.json'))) {
    throw new Error(`${name}: no package.json at ${dir}. Is the monorepo checked out at ${deps.linkRoot}?`);
  }
  const result = spawnSync('bun', ['link'], { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`bun link failed for ${name}:\n${result.stderr}`);
}

function specFor(mode: 'link' | 'npm', name: string, deps: DepsFile): string | null | undefined {
  const entry = deps.packages[name];
  if (!entry) return undefined;
  if (mode === 'link') return `link:${name}`;
  if (entry.version === null) return null;
  return entry.version;
}

/**
 * Point every local copy of each singleton at the monorepo's copy. Bun keeps
 * a dependency declared by one workspace inside that workspace's
 * `node_modules`, so the root and each workspace are checked.
 */
function shareSingletons(deps: DepsFile): void {
  const monorepoModules = path.resolve(ROOT, deps.linkRoot, '..', 'node_modules');
  const moduleDirs = [ROOT, ...WORKSPACES.map(workspace => path.join(ROOT, workspace))].map(dir =>
    path.join(dir, 'node_modules'),
  );
  for (const name of SINGLETONS) {
    const shared = path.join(monorepoModules, name);
    if (!existsSync(shared)) throw new Error(`${name}: not installed in the monorepo (${shared}).`);
    const sharedVersion = readJson(path.join(shared, 'package.json'), manifestSchema).version;
    for (const modules of moduleDirs) {
      const local = path.join(modules, name);
      if (!existsSync(local)) continue;
      if (lstatSync(local).isSymbolicLink() && realpathSync(local) === realpathSync(shared)) continue;
      const localVersion = readJson(path.join(local, 'package.json'), manifestSchema).version;
      if (localVersion !== sharedVersion) {
        throw new Error(
          `${name}: ${path.relative(ROOT, local)} has ${localVersion ?? '?'} but the monorepo has ${sharedVersion ?? '?'}. Pin the same version before linking.`,
        );
      }
      rmSync(local, { recursive: true, force: true });
      symlinkSync(realpathSync(shared), local, 'dir');
      console.log(`shared    ${path.relative(ROOT, local).padEnd(36)} -> monorepo copy (${sharedVersion ?? '?'})`);
    }
  }
}

// ---------------------------------------------------------------------------
// candidate mode
// ---------------------------------------------------------------------------

/** The part of the release tool's `candidate.json` this script reads. */
const candidateFileSchema = z.object({
  packages: z.array(z.object({ name: z.string().startsWith('@arki/'), tarball: z.string().min(1) })),
});

const rootManifestSchema = z.looseObject({ overrides: z.record(z.string(), z.string()).optional() });

/** One line of the JSON report `bun release:arki demo-check` parses. */
type Step = { id: string; ok: boolean; detail: string };

/** Never copied into the temp demo: installs and build output are rebuilt, git state is irrelevant. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.turbo', '.output', '.nitro', '.tanstack', 'dist']);

function tail(text: string, lines = 25): string {
  return text.trim().split('\n').slice(-lines).join('\n');
}

/** Runs one gate with its output captured, so stdout stays a single JSON line. */
function gate(id: string, args: string[], cwd: string): Step {
  // @types/node says stdout and stderr are strings, but when the spawn itself
  // fails (no `bun` on PATH) Node leaves them undefined and Bun sets them null.
  const result: SpawnSyncReturns<string | null | undefined> = spawnSync('bun', args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    maxBuffer: 64 * 1024 * 1024,
  });
  const command = `bun ${args.join(' ')}`;
  if (result.status === 0) return { id, ok: true, detail: `${command}: ok` };
  const why = result.error?.message ?? `exit ${String(result.status ?? result.signal)}`;
  return {
    id,
    ok: false,
    detail: `${command} failed (${why}):\n${tail(`${result.stdout ?? ''}\n${result.stderr ?? ''}`)}`,
  };
}

/**
 * Rewrites the copied manifests: every `@arki/*` package the candidate has
 * points at its tarball, every other one at its exact pin. The tarballs also
 * become root `overrides`, because they depend on each other at versions npm
 * may not have yet; the override makes every copy resolve to the candidate's
 * bytes (Bun honors only flat `overrides`).
 */
function prepareCopy(dir: string, tarballs: ReadonlyMap<string, string>, deps: DepsFile): Step {
  const problems: string[] = [];
  for (const [name, tarball] of tarballs) {
    if (!existsSync(tarball)) problems.push(`${name}: tarball missing at ${tarball}`);
  }
  let fromCandidate = 0;
  for (const workspace of WORKSPACES) {
    const manifestPath = path.join(dir, workspace, 'package.json');
    const manifest = readJson(manifestPath, manifestSchema);
    for (const field of ['dependencies', 'devDependencies'] as const) {
      const block = manifest[field];
      if (!block) continue;
      for (const name of Object.keys(block)) {
        if (!name.startsWith('@arki/')) continue;
        const tarball = tarballs.get(name);
        const pinned = deps.packages[name]?.version;
        if (tarball !== undefined) {
          block[name] = `file:${tarball}`;
          fromCandidate += 1;
        } else if (pinned !== undefined && pinned !== null) {
          block[name] = pinned;
        } else {
          problems.push(`${workspace}: ${name} is not in the candidate and has no released version in arki.deps.json`);
        }
      }
    }
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  const rootPath = path.join(dir, 'package.json');
  const root = readJson(rootPath, rootManifestSchema);
  const overrides = Object.fromEntries([...tarballs].map(([name, tarball]) => [name, `file:${tarball}`]));
  writeFileSync(rootPath, `${JSON.stringify({ ...root, overrides: { ...root.overrides, ...overrides } }, null, 2)}\n`);
  if (problems.length > 0) return { id: 'prepare', ok: false, detail: problems.join('\n') };
  return {
    id: 'prepare',
    ok: true,
    detail: `${String(fromCandidate)} @arki dependency spec(s) point at candidate tarballs; ${String(tarballs.size)} tarball(s) set as overrides`,
  };
}

/** Install, typecheck, test and build the demo against a candidate, in a temp copy. */
function checkCandidate(args: readonly string[], deps: DepsFile): Step[] {
  const candidateDirs = args.filter(arg => arg !== '').map(arg => path.resolve(arg));
  if (candidateDirs.length === 0) {
    return [
      { id: 'prepare', ok: false, detail: 'Usage: bun scripts/arki-deps.ts candidate <candidate dir> [<dir>...]' },
    ];
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'faultline-candidate-'));
  try {
    const tarballs = new Map<string, string>();
    for (const candidateDir of candidateDirs) {
      const candidate = readJson(path.join(candidateDir, 'candidate.json'), candidateFileSchema);
      for (const p of candidate.packages) {
        if (!tarballs.has(p.name)) tarballs.set(p.name, path.resolve(candidateDir, p.tarball));
      }
    }
    cpSync(ROOT, dir, { recursive: true, filter: source => !SKIP_DIRS.has(path.basename(source)) });
    const prepared = prepareCopy(dir, tarballs, deps);
    if (!prepared.ok) return [prepared];
    const install = gate('install', ['install'], dir);
    if (!install.ok) return [prepared, install];
    return [
      prepared,
      install,
      gate('typecheck', ['run', 'typecheck'], dir),
      gate('test', ['run', 'test'], dir),
      gate('build', ['run', 'build'], dir),
    ];
  } catch (cause) {
    return [{ id: 'prepare', ok: false, detail: cause instanceof Error ? cause.message : String(cause) }];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const mode = parseMode(process.argv[2]);
  const deps = readJson(path.join(ROOT, 'arki.deps.json'), depsFileSchema);
  if (mode === 'candidate') {
    const steps = checkCandidate(process.argv.slice(3), deps);
    process.stdout.write(`${JSON.stringify({ steps })}\n`);
    process.exitCode = steps.every(s => s.ok) ? 0 : 1;
    return;
  }
  const unreleased = new Set<string>();
  const linked = new Set<string>();
  const rows: string[] = [];
  const pending: { manifestPath: string; manifest: z.infer<typeof manifestSchema> }[] = [];

  for (const workspace of WORKSPACES) {
    const manifestPath = path.join(ROOT, workspace, 'package.json');
    const raw = readFileSync(manifestPath, 'utf8');
    const manifest = manifestSchema.parse(JSON.parse(raw));
    let changed = false;

    for (const field of ['dependencies', 'devDependencies'] as const) {
      const block = manifest[field];
      if (!block) continue;
      for (const name of Object.keys(block)) {
        if (!name.startsWith('@arki/')) continue;
        if (!(name in deps.packages)) {
          throw new Error(`${workspace}/package.json depends on ${name}, but arki.deps.json does not list it.`);
        }
        const current = block[name] ?? '';
        if (mode === 'status') {
          rows.push(`${workspace.padEnd(8)} ${name.padEnd(24)} ${current}`);
          continue;
        }
        if (mode === 'link' && !linked.has(name)) {
          registerGlobalLink(name, deps);
          linked.add(name);
        }
        const next = specFor(mode, name, deps);
        if (next === null) {
          unreleased.add(name);
          continue;
        }
        if (next !== undefined && next !== current) {
          block[name] = next;
          changed = true;
          rows.push(`${workspace.padEnd(8)} ${name.padEnd(24)} ${current} -> ${next}`);
        }
      }
    }

    if (changed) pending.push({ manifestPath, manifest });
  }

  for (const row of rows) console.log(row);
  if (mode === 'status') return;

  // Nothing is written until every package has a specifier: a failed switch
  // must not leave one workspace on npm and the other on links.
  if (unreleased.size > 0) {
    const list = [...unreleased].sort().join(', ');
    console.error(`\nCannot switch to npm: these packages are not released yet: ${list}`);
    console.error('Release them (arki-release skill) and set their version in arki.deps.json.');
    process.exit(1);
  }
  for (const { manifestPath, manifest } of pending) {
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  if (rows.length === 0) console.log(`Manifests already in ${mode} mode.`);
  if (linked.size > 0) console.log(`Registered ${linked.size} global link(s) with bun link.`);

  run('bun', ['install'], ROOT);
  // The manifests were re-serialized above; prettier (packagejson plugin)
  // owns their key order, so hand them back before the format gate sees them.
  if (pending.length > 0) run('bun', ['run', 'format:fix'], ROOT);
  if (mode === 'link') shareSingletons(deps);
  console.log(`\nDone: ${mode} mode.`);
}

main();
