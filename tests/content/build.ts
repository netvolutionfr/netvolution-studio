// Exports a site with content collections (CO-09) and builds it with Astro outside the repository:
// the catalog fixture by default. Usage: node tests/content/build.ts [workdir] [fixture name]
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registry } from '@ns/components/definitions';
import { type Entry, loadSite, type Site } from '@ns/core';
import { exportProject } from '../../packages/export-astro/src/write.ts';

const repo = join(import.meta.dirname, '../..');
export const MEDIA = join(repo, 'fixtures/media');

/** A fixture and its entries (`fixtures/entries/<name>.json`, by collection). */
export async function fixture(name: string): Promise<{ doc: Site; entries: Record<string, Entry[]> }> {
  const loaded = loadSite(
    JSON.parse(await readFile(join(repo, 'fixtures', `${name}.json`), 'utf8')),
    registry,
  );
  if (!loaded.ok) throw new Error(`${name}: ${JSON.stringify(loaded.diagnostics)}`);
  const entries = JSON.parse(await readFile(join(repo, 'fixtures/entries', `${name}.json`), 'utf8'));
  return { doc: loaded.doc, entries };
}

if (import.meta.main) {
  const { doc, entries } = await fixture(process.argv[3] ?? 'catalog');
  const dir = process.argv[2] ?? join(await mkdtemp(join(tmpdir(), 'ns-content-')), 'site');
  await exportProject(doc, registry, dir, { mediaDirs: [MEDIA], entries });
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' });
  execFileSync(join(dir, 'node_modules/.bin/astro'), ['build'], { cwd: dir, stdio: 'inherit' });
  console.log(dir);
}
