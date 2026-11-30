import { execFileSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from './api.ts';

// Static build in the background with bundled dependencies (PU-01) and ZIP (PU-03), against a fake
// Astro: fast and offline. The real build is covered by `npm run demo:site`.
const repo = join(import.meta.dirname, '../../..');
const H = { 'x-ns-request': '1', 'content-type': 'application/json' };
let dir = '';
const servers: (() => void)[] = [];

/** An API whose bundled `astro` writes a small site, after `delay` ms. */
async function apiWith(name: string, delay: number) {
  const deps = join(dir, name, 'node_modules');
  await mkdir(join(deps, 'astro/bin'), { recursive: true });
  await writeFile(
    join(deps, 'astro/bin/astro.mjs'),
    `import { mkdirSync, writeFileSync } from 'node:fs';
console.log('building with', process.execPath);
setTimeout(() => {
  mkdirSync('dist/about', { recursive: true });
  writeFileSync('dist/index.html', '<h1>Home</h1>');
  writeFileSync('dist/about/index.html', '<h1>About</h1>'.repeat(200));
  writeFileSync('dist/.htaccess', 'Redirect 301 /old /about/');
}, ${delay});`,
  );
  const api = createApi({
    dataDir: join(dir, name, 'data'),
    mediaDirs: [join(repo, 'fixtures/media')],
    exportsDir: join(dir, name, 'exports'),
    buildDeps: deps,
  });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  servers.push(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const site = JSON.parse(await readFile(join(repo, 'fixtures/elements.json'), 'utf8'));
  const { id } = (await (
    await fetch(`${base}/api/projects`, { method: 'POST', headers: H, body: JSON.stringify(site) })
  ).json()) as { id: string };
  const doc = await (await fetch(`${base}/api/projects/${id}`)).json();
  const exportBuild = () =>
    fetch(`${base}/api/projects/${id}/export`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ site: doc, build: true }),
    });
  return { base, exportBuild };
}

type Job = { id: string; state: string; log: string[]; staticPath?: string; staticDownload?: string };
const until = async (base: string, id: string) => {
  for (;;) {
    const job = (await (await fetch(`${base}/api/builds/${id}`)).json()) as Job;
    if (job.state !== 'building') return job;
    await new Promise((r) => setTimeout(r, 50));
  }
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ns-build-'));
});
afterAll(async () => {
  for (const close of servers) close();
  await rm(dir, { recursive: true });
});

describe('static build (PU-01) and ZIP (PU-03)', () => {
  it('builds in the background with the bundled dependencies and this Node, then serves a ZIP', async () => {
    const { base, exportBuild } = await apiWith('fast', 0);
    const res = await exportBuild();
    expect(res.status).toBe(201);
    const { path, build } = (await res.json()) as { path: string; build: Job };
    expect(build.state).toBe('building');
    const job = await until(base, build.id);
    expect(job.state, job.log.join('\n')).toBe('done');
    expect(job.log.join('\n')).toContain(process.execPath);
    // A real node_modules in the export, holding links: caches are written there, not in the app.
    expect((await lstat(join(path, 'node_modules'))).isSymbolicLink()).toBe(false);
    expect((await lstat(join(path, 'node_modules/astro'))).isSymbolicLink()).toBe(true);
    expect(await readFile(join(job.staticPath as string, 'index.html'), 'utf8')).toBe('<h1>Home</h1>');

    const zip = await fetch(`${base}/api/exports/${job.staticDownload}.zip`);
    expect([zip.status, zip.headers.get('content-type')]).toEqual([200, 'application/zip']);
    const file = join(dir, 'site.zip');
    await writeFile(file, Buffer.from(await zip.arrayBuffer()));
    execFileSync('unzip', ['-tq', file]); // checksums and sizes
    const listing = execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n');
    expect(listing.sort()).toEqual(['.htaccess', 'about/index.html', 'index.html']);
    expect(execFileSync('unzip', ['-p', file, 'about/index.html'], { encoding: 'utf8' })).toBe(
      '<h1>About</h1>'.repeat(200),
    );
    // Sources are not a static site; malformed names are refused.
    expect((await fetch(`${base}/api/exports/${path.split(/[\\/]/).pop()}.zip`)).status).toBe(404);
    expect((await fetch(`${base}/api/exports/..%2Fx-static.zip`)).status).toBe(404);
  });

  it('one build per project at a time; a build can be cancelled', async () => {
    const { base, exportBuild } = await apiWith('slow', 30_000);
    const { build } = (await (await exportBuild()).json()) as { build: Job };
    expect((await exportBuild()).status).toBe(409);
    const cancelled = await fetch(`${base}/api/builds/${build.id}`, { method: 'DELETE', headers: H });
    expect(cancelled.status).toBe(200);
    expect((await until(base, build.id)).state).toBe('cancelled');
    expect((await fetch(`${base}/api/builds/${build.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await fetch(`${base}/api/builds/0000000000000000`)).status).toBe(404);
  });
});
