// Publishing by SFTP (06-publishing.md PU-04, PU-05; ADR-0029): targets saved with the project without
// their secret, server identity checked against the accepted fingerprint, upload of new or modified
// files under a temporary name then renamed, deletions limited to the files the Studio published.
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
// CommonJS: Node's ES modules see its default export only.
import ssh2, { type ConnectConfig, type SFTPWrapper } from 'ssh2';

const { Client } = ssh2;

export type SftpTarget = {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  auth: 'password' | 'key';
  /** Private key file (OpenSSH format), where the user keeps it; its passphrase is the secret. */
  keyPath?: string;
  /** Folder receiving the site, absolute or relative to the account's home. */
  remotePath: string;
  /** SHA-256 fingerprint of the server's key, accepted by the user (`SHA256:…`). */
  hostKey?: string;
};

export const TARGET_ID = /^[a-z0-9]{8}$/;
const HOST = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$|^\[?[0-9A-Fa-f:]+\]?$/;
const FINGERPRINT = /^SHA256:[A-Za-z0-9+/]{43}$/;
const MANIFEST = '.ns-publish.json';
const MAX_KEY_FILE = 64 * 1024;

/** Checks a target entered by the user; returns an error code (`publish.invalid.*`) or the target. */
export function checkTarget(input: unknown): SftpTarget | string {
  const t = (input ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : '');
  const name = text(t.name, 80);
  const host = text(t.host, 253);
  const username = text(t.username, 128);
  const remotePath = text(t.remotePath, 1024);
  const port = t.port === undefined ? 22 : Number(t.port);
  if (!name) return 'name';
  if (!HOST.test(host)) return 'host';
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'port';
  if (!username || /[\s:@]/.test(username)) return 'username';
  if (t.auth !== 'password' && t.auth !== 'key') return 'auth';
  const keyPath = t.auth === 'key' ? text(t.keyPath, 1024) : '';
  if (t.auth === 'key' && !keyPath) return 'keyPath';
  if (!remotePath || remotePath.includes('\0') || remotePath.split('/').includes('..')) return 'remotePath';
  if (t.hostKey !== undefined && (typeof t.hostKey !== 'string' || !FINGERPRINT.test(t.hostKey)))
    return 'hostKey';
  return {
    id: typeof t.id === 'string' && TARGET_ID.test(t.id) ? t.id : randomBytes(5).toString('hex').slice(0, 8),
    name,
    host,
    port,
    username,
    auth: t.auth,
    ...(keyPath && { keyPath }),
    remotePath,
    ...(typeof t.hostKey === 'string' && { hostKey: t.hostKey }),
  };
}

export const fingerprint = (key: Buffer) =>
  `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;

/** The server presented another key than the accepted one, or none was accepted yet. */
export class HostKeyError extends Error {
  readonly hostKey: string;
  readonly changed: boolean;
  constructor(hostKey: string, changed: boolean) {
    super(changed ? 'host key changed' : 'host key unknown');
    this.hostKey = hostKey;
    this.changed = changed;
  }
}

/** Opens an SFTP session; the server's key must match `target.hostKey`. */
export async function connect(target: SftpTarget, secret: string | null) {
  const config: ConnectConfig = {
    host: target.host.replace(/^\[|\]$/g, ''),
    port: target.port,
    username: target.username,
    readyTimeout: 20_000,
    // A silent connection ends after about 30 s, which fails the operation in progress.
    keepaliveInterval: 10_000,
    keepaliveCountMax: 3,
  };
  if (target.auth === 'password') config.password = secret ?? '';
  else {
    const file = await stat(target.keyPath as string).catch(() => null);
    if (!file?.isFile() || file.size > MAX_KEY_FILE) throw new Error('key file not readable');
    config.privateKey = await readFile(target.keyPath as string);
    if (secret) config.passphrase = secret;
  }
  let presented = '';
  config.hostVerifier = (key: Buffer) => {
    presented = fingerprint(key);
    return presented === target.hostKey;
  };
  const client = new Client();
  return new Promise<{ client: InstanceType<typeof Client>; sftp: SFTPWrapper }>((done, fail) => {
    client
      .on('ready', () => client.sftp((e, sftp) => (e ? fail(e) : done({ client, sftp }))))
      .on('error', (e) => {
        client.end();
        fail(presented && presented !== target.hostKey ? new HostKeyError(presented, !!target.hostKey) : e);
      })
      .connect(config);
  });
}

/**
 * Promise wrappers of the SFTP calls used here. A closed connection fails the call in progress:
 * ssh2 never calls it back otherwise.
 */
function remote(sftp: SFTPWrapper) {
  const closed = new Promise<never>((_, fail) =>
    sftp.once('close', () => fail(new Error('connection closed'))),
  );
  closed.catch(() => undefined);
  const call = <T>(fn: (cb: (e: Error | null | undefined, v: T) => void) => void) =>
    Promise.race([new Promise<T>((done, fail) => fn((e, v) => (e ? fail(e) : done(v)))), closed]);
  return {
    realpath: (p: string) => call<string>((cb) => sftp.realpath(p, cb)),
    isDir: (p: string) =>
      call<{ isDirectory(): boolean }>((cb) => sftp.stat(p, cb)).then(
        (s) => s.isDirectory(),
        () => false,
      ),
    mkdir: (p: string) => call<void>((cb) => sftp.mkdir(p, (e) => cb(e, undefined))),
    unlink: (p: string) => call<void>((cb) => sftp.unlink(p, (e) => cb(e, undefined))),
    put: (local: string, p: string) => call<void>((cb) => sftp.fastPut(local, p, (e) => cb(e, undefined))),
    write: (p: string, data: string) => call<void>((cb) => sftp.writeFile(p, data, (e) => cb(e, undefined))),
    read: (p: string) => call<Buffer>((cb) => sftp.readFile(p, cb)),
    /** Replaces `to` in one step when the server allows it (OpenSSH), else removes it first. */
    replace: async (from: string, to: string) => {
      try {
        await call<void>((cb) => sftp.ext_openssh_rename(from, to, (e) => cb(e, undefined)));
      } catch {
        await call<void>((cb) => sftp.unlink(to, () => cb(null, undefined)));
        await call<void>((cb) => sftp.rename(from, to, (e) => cb(e, undefined)));
      }
    },
  };
}

/** Test connection: identity, authentication, folder present and writable; sends nothing. */
export async function testTarget(target: SftpTarget, secret: string | null) {
  const { client, sftp } = await connect(target, secret);
  try {
    const r = remote(sftp);
    const base = await r.realpath(target.remotePath);
    if (!(await r.isDir(base))) throw new Error('remote folder not found');
    const probe = posix.join(base, `.ns-write-test-${randomBytes(4).toString('hex')}`);
    await r.write(probe, '');
    await r.unlink(probe);
    return base;
  } finally {
    client.end();
  }
}

type Manifest = { files: Record<string, { size: number; sha256: string }> };

/** A path from the manifest is only trusted if it stays inside the target folder. */
const safePath = (p: string) =>
  typeof p === 'string' &&
  p.length > 0 &&
  !p.startsWith('/') &&
  !p.includes('\\') &&
  !p.includes('\0') &&
  p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');

/** Files of the static site, with their size and SHA-256; symbolic links are not followed. */
export async function localFiles(dir: string) {
  const files: Manifest['files'] = {};
  for (const f of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const full = join(f.parentPath, f.name);
    const path = relative(dir, full).split(sep).join('/');
    if (!safePath(path) || path === MANIFEST) continue;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(full)) hash.update(chunk as Buffer);
    files[path] = { size: (await stat(full)).size, sha256: hash.digest('hex') };
  }
  return files;
}

export type Plan = { upload: string[]; unchanged: number; removed: string[] };

/** What a publishing would do, compared with the manifest of the previous one. */
export function planOf(local: Manifest['files'], previous: Manifest['files']): Plan {
  const upload = Object.keys(local).filter(
    (p) => previous[p]?.sha256 !== local[p]?.sha256 || previous[p]?.size !== local[p]?.size,
  );
  return {
    upload: upload.sort(),
    unchanged: Object.keys(local).length - upload.length,
    removed: Object.keys(previous)
      .filter((p) => safePath(p) && !(p in local))
      .sort(),
  };
}

const readManifest = async (r: ReturnType<typeof remote>, base: string): Promise<Manifest['files']> => {
  try {
    const parsed = JSON.parse((await r.read(posix.join(base, MANIFEST))).toString('utf8')) as Manifest;
    return parsed && typeof parsed.files === 'object' ? parsed.files : {};
  } catch {
    return {};
  }
};

export async function planTarget(target: SftpTarget, secret: string | null, staticDir: string) {
  const local = await localFiles(staticDir);
  const { client, sftp } = await connect(target, secret);
  try {
    const r = remote(sftp);
    return planOf(local, await readManifest(r, await r.realpath(target.remotePath)));
  } finally {
    client.end();
  }
}

export type Progress = { files: number; total: number; bytes: number; removed: number; unchanged: number };

/**
 * Publishes `staticDir`: new and modified files under a temporary name then renamed, the manifest
 * last; with `remove`, deletes the files of the previous manifest no longer in the site.
 */
export async function publish(
  target: SftpTarget,
  secret: string | null,
  staticDir: string,
  options: { remove: boolean; signal: AbortSignal; progress: (p: Progress) => void },
) {
  const local = await localFiles(staticDir);
  const { client, sftp } = await connect(target, secret);
  const stop = () => client.end();
  options.signal.addEventListener('abort', stop);
  try {
    const r = remote(sftp);
    const base = await r.realpath(target.remotePath);
    if (!(await r.isDir(base))) throw new Error('remote folder not found');
    const plan = planOf(local, await readManifest(r, base));
    const p: Progress = {
      files: 0,
      total: plan.upload.length,
      bytes: 0,
      removed: 0,
      unchanged: plan.unchanged,
    };
    options.progress({ ...p });
    const made = new Set<string>();
    for (const path of plan.upload) {
      options.signal.throwIfAborted();
      // Parent folders, created once.
      const parts = path.split('/').slice(0, -1);
      for (let i = 1; i <= parts.length; i++) {
        const dir = posix.join(base, ...parts.slice(0, i));
        if (made.has(dir)) continue;
        if (!(await r.isDir(dir))) await r.mkdir(dir);
        made.add(dir);
      }
      const to = posix.join(base, path);
      const tmp = `${to}.ns-tmp-${randomBytes(4).toString('hex')}`;
      await r.put(join(staticDir, ...path.split('/')), tmp);
      await r.replace(tmp, to);
      p.files++;
      p.bytes += local[path]?.size ?? 0;
      options.progress({ ...p });
    }
    if (options.remove) {
      for (const path of plan.removed) {
        options.signal.throwIfAborted();
        await r.unlink(posix.join(base, path)).catch(() => undefined);
        p.removed++;
      }
    }
    // Files no longer in the site but kept stay listed: a later publishing can still remove them.
    const kept = options.remove
      ? {}
      : Object.fromEntries(plan.removed.map((f) => [f, { size: 0, sha256: '' }]));
    const manifest = posix.join(base, MANIFEST);
    const tmp = `${manifest}.ns-tmp-${randomBytes(4).toString('hex')}`;
    await r.write(tmp, `${JSON.stringify({ files: { ...kept, ...local } }, null, 1)}\n`);
    await r.replace(tmp, manifest);
    options.progress({ ...p });
    return p;
  } finally {
    options.signal.removeEventListener('abort', stop);
    stop();
  }
}
