// Static build of an export (SB-10, 06-publishing.md PU-01, ADR-0029) as a background job, and the
// ZIP of a static site (PU-03).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, readdir, stat, symlink } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { Writable } from 'node:stream';
import { crc32, createDeflateRaw } from 'node:zlib';

export type BuildState = 'building' | 'done' | 'failed' | 'cancelled';
export type BuildJob = {
  id: string;
  projectId: string;
  state: BuildState;
  /** Last lines of the build output, shown while it runs and on failure. */
  log: string[];
  staticDir: string;
};

const LOG_LINES = 30;
const TIMEOUT = 10 * 60_000;

/**
 * Links the bundled dependencies (desktop application) into the export: a real `node_modules`
 * holding one link per package, so that Astro and Vite write their caches in the export, never in
 * the application.
 */
async function linkDeps(deps: string, outDir: string) {
  const modules = join(outDir, 'node_modules');
  await mkdir(modules, { recursive: true });
  for (const name of await readdir(deps)) {
    if (name.startsWith('.')) continue;
    // 'junction': directory links without administrator rights on Windows; ignored elsewhere.
    await symlink(join(deps, name), join(modules, name), 'junction');
  }
}

/** Runs a command, keeping the tail of its output; rejects with that tail on failure. */
function run(cmd: string, args: string[], cwd: string, signal: AbortSignal, log: string[]) {
  return new Promise<void>((done, fail) => {
    const child = spawn(cmd, args, {
      cwd,
      signal,
      // Astro collects anonymous usage data by default: never from the Studio.
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' },
    });
    const collect = (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) if (line.trim()) log.push(line);
      log.splice(0, Math.max(0, log.length - LOG_LINES));
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`exit ${code}`))));
  });
}

export function createBuilds(options: { deps?: string | undefined }) {
  const jobs = new Map<string, BuildJob & { abort: AbortController }>();

  const busy = (projectId: string) =>
    [...jobs.values()].some((job) => job.projectId === projectId && job.state === 'building');

  /** Starts the build of the Astro sources in `outDir`; one running build per project. */
  function start(projectId: string, outDir: string, staticDir: string): BuildJob | null {
    if (busy(projectId)) return null;
    const abort = new AbortController();
    const job = {
      id: randomBytes(8).toString('hex'),
      projectId,
      state: 'building' as BuildState,
      log: [] as string[],
      staticDir,
      abort,
    };
    jobs.set(job.id, job);
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(TIMEOUT)]);
    void (async () => {
      if (options.deps) {
        // Bundled dependencies and Node: offline, without npm (desktop application, ADR-0029).
        await linkDeps(options.deps, outDir);
        await run(
          process.execPath,
          [join(outDir, 'node_modules/astro/bin/astro.mjs'), 'build'],
          outDir,
          signal,
          job.log,
        );
      } else {
        await run('npm', ['ci', '--no-audit', '--no-fund'], outDir, signal, job.log);
        await run('npm', ['run', 'build'], outDir, signal, job.log);
      }
      await cp(join(outDir, 'dist'), staticDir, { recursive: true });
      job.state = 'done';
    })().catch((e: Error) => {
      job.state = abort.signal.aborted ? 'cancelled' : 'failed';
      if (job.state === 'failed') job.log.push(e.message);
    });
    return view(job);
  }

  const view = ({ abort: _, ...job }: BuildJob & { abort: AbortController }): BuildJob => ({
    ...job,
    log: [...job.log],
  });
  const get = (id: string) => {
    const job = jobs.get(id);
    return job && view(job);
  };
  const cancel = (id: string) => {
    const job = jobs.get(id);
    if (job?.state === 'building') job.abort.abort();
    return job && view(job);
  };
  return { busy, start, get, cancel };
}

/**
 * Writes `dir` as a ZIP (deflate) to `out`, paths relative to `dir` (`index.html` at the root).
 * ponytail: no ZIP64, so 65,535 files and 4 GB at most; a static site stays far below.
 */
export async function writeZip(dir: string, out: Writable) {
  const write = (data: Buffer) =>
    new Promise<void>((done, fail) => out.write(data, (e) => (e ? fail(e) : done())));
  const central: Buffer[] = [];
  let offset = 0;
  const files = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .sort();
  for (const file of files) {
    const name = Buffer.from(relative(dir, file).split(sep).join('/'));
    // Read twice (checksum, then compression): no whole file in memory.
    let crc = 0;
    for await (const chunk of createReadStream(file)) crc = crc32(chunk as Buffer, crc);
    const size = (await stat(file)).size;
    const deflated: Buffer[] = [];
    for await (const chunk of createReadStream(file).pipe(createDeflateRaw())) deflated.push(chunk as Buffer);
    const data = Buffer.concat(deflated);
    const header = (signature: number, extra: number) => {
      const h = Buffer.alloc(extra);
      h.writeUInt32LE(signature, 0);
      return h;
    };
    const local = header(0x04034b50, 30);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = header(0x02014b50, 46);
    entry.writeUInt16LE(20, 4); // made by
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    await write(Buffer.concat([local, name, data]));
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  await write(Buffer.concat([directory, end]));
  out.end();
}
