import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from './api.ts';
import { checkTarget, planOf } from './publish.ts';
import { memorySecrets } from './secrets.ts';
import { startSftpServer, type TestServer } from './sftp-server.test-helper.ts';

// Publishing by SFTP (06-publishing.md PU-04, PU-05) through the API, against an SFTP server of the
// tests and a keychain in memory.
const repo = join(import.meta.dirname, '../../..');
const H = { 'x-ns-request': '1', 'content-type': 'application/json' };
const PASSWORD = 'correct horse battery staple';
let dir = '';
let base = '';
let sftp: TestServer;
const secrets = memorySecrets();
const closers: (() => unknown)[] = [];

const json = async (path: string, init?: RequestInit) => {
  const res = await fetch(`${base}${path}`, init);
  return { status: res.status, body: await res.json() };
};
const post = (path: string, body: unknown = {}) =>
  json(path, { method: 'POST', headers: H, body: JSON.stringify(body) });
const put = (path: string, body: unknown) =>
  json(path, { method: 'PUT', headers: H, body: JSON.stringify(body) });

/** A static build of the project, as the export writes it. */
async function staticBuild(id: string, stamp: string, files: Record<string, string>) {
  const name = `${id}-${stamp}-static`;
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(dir, 'exports', name, path, '..'), { recursive: true });
    await writeFile(join(dir, 'exports', name, path), content);
  }
  return name;
}
const remote = (path: string) => readFile(join(dir, 'remote', 'www', path), 'utf8');
const exists = (path: string) =>
  stat(join(dir, 'remote', 'www', path)).then(
    () => true,
    () => false,
  );

async function publishAndWait(id: string, tid: string, name: string, remove = false) {
  const { body: job } = await post(`/api/projects/${id}/targets/${tid}/publish`, { static: name, remove });
  for (;;) {
    const { body } = await json(`/api/publishes/${job.id}`);
    if (body.state !== 'publishing') return body;
    await new Promise((r) => setTimeout(r, 30));
  }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ns-publish-'));
  await mkdir(join(dir, 'remote', 'www'), { recursive: true });
  sftp = await startSftpServer(join(dir, 'remote'), PASSWORD);
  closers.push(() => sftp.close());
  const api = createApi({
    dataDir: join(dir, 'data'),
    mediaDirs: [join(repo, 'fixtures/media')],
    exportsDir: join(dir, 'exports'),
    secrets,
  });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  closers.push(() => server.close());
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  for (const close of closers) await close();
  await rm(dir, { recursive: true });
});

const newProject = async () => {
  const site = JSON.parse(await readFile(join(repo, 'fixtures/elements.json'), 'utf8'));
  return (await post('/api/projects', site)).body.id as string;
};

describe('publishing targets and SFTP (PU-04, PU-05)', () => {
  it('validates targets', () => {
    const ok = {
      name: 'Prod',
      host: 'sftp.example.com',
      username: 'site',
      auth: 'password',
      remotePath: 'www',
    };
    expect(checkTarget(ok)).toMatchObject({ ...ok, port: 22 });
    expect(checkTarget({ ...ok, host: 'sftp://x' })).toBe('host');
    expect(checkTarget({ ...ok, remotePath: 'www/../..' })).toBe('remotePath');
    expect(checkTarget({ ...ok, auth: 'key' })).toBe('keyPath');
    expect(checkTarget({ ...ok, hostKey: 'MD5:aa' })).toBe('hostKey');
    expect(checkTarget({ ...ok, port: 70000 })).toBe('port');
  });

  it('plans against the previous manifest; a tampered manifest never reaches outside the folder', () => {
    const f = (sha256: string) => ({ size: 1, sha256 });
    expect(
      planOf(
        { 'a.html': f('1'), 'b.html': f('2') },
        { 'a.html': f('1'), 'b.html': f('x'), 'old.html': f('3'), '../etc/passwd': f('4'), '/abs': f('5') },
      ),
    ).toEqual({ upload: ['b.html'], unchanged: 1, removed: ['old.html'] });
  });

  it('accepts the server identity, publishes only what changed, deletes only what it published', async () => {
    const id = await newProject();
    const target = {
      name: 'Test',
      host: '127.0.0.1',
      port: sftp.port,
      username: 'site',
      auth: 'password',
      remotePath: 'www',
    };
    const created = await put(`/api/projects/${id}/targets`, { target, secret: PASSWORD });
    expect(created.status).toBe(201);
    expect(created.body.secret).toBe(true);
    const tid = created.body.id as string;
    // The secret is in the keychain only: neither in the project, nor in an answer.
    expect(JSON.stringify(created.body)).not.toContain(PASSWORD);
    expect(await readFile(join(dir, 'data/projects', id, 'publish.json'), 'utf8')).not.toContain(PASSWORD);
    expect(JSON.stringify((await json(`/api/projects/${id}/targets`)).body)).not.toContain(PASSWORD);
    expect(JSON.stringify((await json(`/api/projects/${id}/archive`)).body)).not.toContain(PASSWORD);
    expect(secrets.all.get(`${id}/${tid}`)).toBe(PASSWORD);

    // First connection: the fingerprint is shown, nothing more happens until it is accepted.
    const unknown = await post(`/api/projects/${id}/targets/${tid}/test`);
    expect(unknown.body).toMatchObject({ state: 'unknownHost', hostKey: expect.stringMatching(/^SHA256:/) });
    await put(`/api/projects/${id}/targets`, {
      target: { ...target, id: tid, hostKey: unknown.body.hostKey },
    });
    expect((await post(`/api/projects/${id}/targets/${tid}/test`)).body).toEqual({
      state: 'ok',
      path: '/www',
    });

    const first = await staticBuild(id, '2026-01-01T00-00-00', {
      'index.html': '<h1>Home</h1>',
      'about/index.html': '<h1>About</h1>',
      '.htaccess': 'ErrorDocument 404 /404.html',
    });
    await writeFile(join(dir, 'remote/www/stats.html'), 'host file');
    const plan = await post(`/api/projects/${id}/targets/${tid}/plan`, { static: first });
    expect(plan.body.plan).toEqual({
      upload: ['.htaccess', 'about/index.html', 'index.html'],
      unchanged: 0,
      removed: [],
    });
    expect(await publishAndWait(id, tid, first)).toMatchObject({
      state: 'done',
      progress: { files: 3, total: 3 },
    });
    expect(await remote('about/index.html')).toBe('<h1>About</h1>');
    expect((await readdir(join(dir, 'remote/www'))).filter((f) => f.includes('.ns-tmp-'))).toEqual([]);

    // Second publishing: only the modified file; about/ is no longer in the site.
    const second = await staticBuild(id, '2026-01-02T00-00-00', {
      'index.html': '<h1>Home, again</h1>',
      '.htaccess': 'ErrorDocument 404 /404.html',
    });
    sftp.writes.length = 0;
    expect(await publishAndWait(id, tid, second)).toMatchObject({
      state: 'done',
      progress: { files: 1, unchanged: 1 },
    });
    expect(sftp.writes.filter((w) => !w.includes('.ns-publish'))).toEqual([
      expect.stringMatching(/^www\/index\.html\.ns-tmp-/),
    ]);
    expect(await remote('index.html')).toBe('<h1>Home, again</h1>');
    expect(await exists('about/index.html')).toBe(true); // not deleted by default
    const removal = await post(`/api/projects/${id}/targets/${tid}/plan`, { static: second });
    expect(removal.body.plan.removed).toEqual(['about/index.html']);
    expect(await publishAndWait(id, tid, second, true)).toMatchObject({
      state: 'done',
      progress: { removed: 1 },
    });
    expect(await exists('about/index.html')).toBe(false);
    expect(await remote('stats.html')).toBe('host file'); // never published by the Studio

    // An interrupted transfer leaves the online file as it was.
    const third = await staticBuild(id, '2026-01-03T00-00-00', { 'index.html': '<h1>Broken</h1>' });
    sftp.failOn.value = 'index.html';
    expect((await publishAndWait(id, tid, third)).state).toBe('failed');
    sftp.failOn.value = '';
    expect(await remote('index.html')).toBe('<h1>Home, again</h1>');

    // Another project's build, a wrong password.
    expect(
      (
        await post(`/api/projects/${id}/targets/${tid}/plan`, {
          static: 'p0000000000-2026-01-01T00-00-00-static',
        })
      ).status,
    ).toBe(404);
    await put(`/api/projects/${id}/targets`, {
      target: { ...target, id: tid, hostKey: unknown.body.hostKey },
      secret: 'wrong',
    });
    expect((await post(`/api/projects/${id}/targets/${tid}/test`)).status).toBe(502);

    // Another server identity: refused, nothing sent.
    const other = await startSftpServer(join(dir, 'remote'), PASSWORD);
    closers.push(() => other.close());
    await put(`/api/projects/${id}/targets`, {
      target: { ...target, id: tid, hostKey: unknown.body.hostKey, port: other.port },
    });
    // Changing the port forgets the accepted identity: it must be accepted again.
    expect((await post(`/api/projects/${id}/targets/${tid}/test`)).body.state).toBe('unknownHost');
    await put(`/api/projects/${id}/targets`, {
      target: { ...target, id: tid, port: other.port, hostKey: unknown.body.hostKey },
    });
    expect((await post(`/api/projects/${id}/targets/${tid}/test`)).body.state).toBe('changedHost');
    const refused = await publishAndWait(id, tid, third);
    expect(refused).toMatchObject({ state: 'failed', error: { key: 'server.hostKeyChanged' } });
    expect(other.writes).toEqual([]);

    // Deleting the target, then the project, empties the keychain.
    await put(`/api/projects/${id}/targets`, { target: { ...target, name: 'Second' }, secret: 'two' });
    await fetch(`${base}/api/projects/${id}/targets/${tid}`, { method: 'DELETE', headers: H });
    expect(secrets.all.has(`${id}/${tid}`)).toBe(false);
    expect([...secrets.all.keys()].filter((k) => k.startsWith(id))).toHaveLength(1);
    await fetch(`${base}/api/projects/${id}`, { method: 'DELETE', headers: H });
    expect([...secrets.all.keys()].filter((k) => k.startsWith(id))).toHaveLength(0);
  }, 60_000);

  it('does not exist without the keychain (hosted instance)', async () => {
    const api = createApi({ dataDir: join(dir, 'hosted'), exportsDir: join(dir, 'exports-hosted') });
    const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    closers.push(() => server.close());
    const hosted = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    expect(await (await fetch(`${hosted}/api/publish`)).json()).toEqual({ available: false });
    const site = JSON.parse(await readFile(join(repo, 'fixtures/elements.json'), 'utf8'));
    const { id } = await (
      await fetch(`${hosted}/api/projects`, { method: 'POST', headers: H, body: JSON.stringify(site) })
    ).json();
    expect((await fetch(`${hosted}/api/projects/${id}/targets`)).status).toBe(404);
  });
});
