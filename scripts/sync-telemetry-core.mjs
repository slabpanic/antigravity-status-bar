#!/usr/bin/env node
/**
 * Syncs the pure zero-dependency ESM telemetry core from ../antigravity-usage-monitor
 * into ./vendor/usage-monitor preserving relative paths expected by backend/core/paths.mjs,
 * then prunes unreachable modules and host-only scripts outside worker/telemetry-worker.mjs's
 * import closure.
 *
 * Pass `--prune-only` to prune the existing ./vendor/usage-monitor directory in place.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const EXT_ROOT = resolve(SCRIPT_DIR, '..');
const SOURCE_ROOT = resolve(EXT_ROOT, '..', 'antigravity-usage-monitor');
const VENDOR_ROOT = join(EXT_ROOT, 'vendor', 'usage-monitor');
const WORKER_ENTRY = join(EXT_ROOT, 'worker', 'telemetry-worker.mjs');
const REQUIRED_DATA_FILES = new Set([
  join(VENDOR_ROOT, 'plugin.json'),
  join(VENDOR_ROOT, 'pricing-catalog.json'),
]);

function collectImportClosure(entryFile) {
  const visited = new Set();
  const queue = [resolve(entryFile)];
  const importRe = /(?:from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"])/g;

  while (queue.length > 0) {
    const file = queue.shift();
    if (!file || visited.has(file) || !existsSync(file)) continue;
    visited.add(file);
    const src = readFileSync(file, 'utf8');
    let match;
    while ((match = importRe.exec(src)) !== null) {
      const spec = match[1] || match[2] || match[3];
      if (!spec || !spec.startsWith('.')) continue;
      const target = resolve(dirname(file), spec);
      if (existsSync(target) && statSync(target).isFile()) {
        queue.push(target);
      }
    }
  }
  return visited;
}

function listAllFiles(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listAllFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function removeEmptyDirs(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      removeEmptyDirs(join(dir, entry.name));
    }
  }
  if (dir !== VENDOR_ROOT && readdirSync(dir).length === 0) {
    rmSync(dir, { recursive: true, force: true });
  }
}

function pruneUnreachableVendorFiles() {
  const reachable = collectImportClosure(WORKER_ENTRY);
  const allVendor = listAllFiles(VENDOR_ROOT);
  let removedCount = 0;
  let removedBytes = 0;

  for (const file of allVendor) {
    if (reachable.has(file) || REQUIRED_DATA_FILES.has(file)) {
      continue;
    }
    removedBytes += statSync(file).size;
    rmSync(file, { force: true });
    removedCount += 1;
  }

  removeEmptyDirs(VENDOR_ROOT);
  const keptCount = allVendor.length - removedCount;
  console.log(
    `[sync:vendor] Pruned ${removedCount} unreachable files (${(removedBytes / 1024).toFixed(1)} KB); kept ${keptCount} files in ${relative(EXT_ROOT, VENDOR_ROOT)}`
  );
}

const pruneOnly = process.argv.includes('--prune-only');

if (!pruneOnly) {
  if (!existsSync(join(SOURCE_ROOT, 'plugin.json'))) {
    console.error(`[sync:vendor] Source repository not found at ${SOURCE_ROOT}`);
    process.exit(1);
  }

  rmSync(VENDOR_ROOT, { recursive: true, force: true });
  mkdirSync(join(VENDOR_ROOT, 'sidecars', 'panel'), { recursive: true });

  cpSync(join(SOURCE_ROOT, 'plugin.json'), join(VENDOR_ROOT, 'plugin.json'));
  cpSync(join(SOURCE_ROOT, 'pricing-catalog.json'), join(VENDOR_ROOT, 'pricing-catalog.json'));
  cpSync(
    join(SOURCE_ROOT, 'sidecars', 'panel', 'backend'),
    join(VENDOR_ROOT, 'sidecars', 'panel', 'backend'),
    { recursive: true }
  );
  cpSync(
    join(SOURCE_ROOT, 'sidecars', 'panel', 'shared'),
    join(VENDOR_ROOT, 'sidecars', 'panel', 'shared'),
    { recursive: true }
  );
  console.log(`[sync:vendor] Synced telemetry core from ${SOURCE_ROOT}`);
}

pruneUnreachableVendorFiles();
