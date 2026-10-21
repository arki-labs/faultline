import { createRequire } from 'node:module';

import type { XrayAttributes } from './types';

/**
 * Which package a span belongs to.
 *
 * Priority: an explicit `arki.package` attribute, then the DOT plugin name,
 * then the instrumentation scope. The plugin map exists because DOT plugins do
 * not declare their source package yet (lib-gaps #5).
 */
const PLUGIN_PACKAGES: Readonly<Record<string, string>> = {
  log: '@arki/log',
  db: '@arki/db',
  'db-migrations': '@arki/db',
  kv: '@arki/kv',
  http: '@arki/http',
  queue: '@arki/queue',
  'delivery-queue': '@arki/queue',
  'worker-supervisor': '@faultline/backend',
  schedule: '@arki/schedule',
  env: '@arki/env',
};

const APP_PACKAGE = '@faultline/backend';

// #region attribute-package
export function attributePackage(attributes: XrayAttributes, scope: string, spanName: string): string {
  const explicit = attributes['arki.package'];
  if (typeof explicit === 'string') return explicit;

  const plugin = attributes['dot.plugin.name'];
  if (typeof plugin === 'string') return PLUGIN_PACKAGES[plugin] ?? APP_PACKAGE;

  if (spanName.startsWith('dot.') || scope === '@arki/dot') return '@arki/dot';
  return scope;
}
// #endregion attribute-package

const require = createRequire(import.meta.url);
const versionCache = new Map<string, string | undefined>();

/**
 * Installed version of a package, read from its `package.json` export.
 * Best-effort: a package that does not export it, or that the bundler inlined,
 * gets no version chip (lib-gaps #6).
 */
export function packageVersion(name: string): string | undefined {
  if (versionCache.has(name)) return versionCache.get(name);
  let version: string | undefined;
  try {
    const manifest: unknown = require(`${name}/package.json`);
    if (typeof manifest === 'object' && manifest !== null && 'version' in manifest) {
      const value = (manifest as { version?: unknown }).version;
      version = typeof value === 'string' ? value : undefined;
    }
  } catch {
    version = undefined;
  }
  versionCache.set(name, version);
  return version;
}
