// A small SFTP server for the tests (PU-05): password authentication, one folder as its root, the
// requests the Studio uses. Not a general SFTP server.
import { closeSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import { join, normalize } from 'node:path';
import ssh2, { type Connection } from 'ssh2';

const { Server, utils } = ssh2;
const { STATUS_CODE, flagsToString } = utils.sftp;

export type TestServer = {
  port: number;
  /** Paths of the files written (OPEN for writing), relative to the root. */
  writes: string[];
  /** A write of a path containing this text fails midway. */
  failOn: { value: string };
  close(): Promise<void>;
};

export async function startSftpServer(root: string, password: string, hostKey?: string): Promise<TestServer> {
  const key = hostKey ?? utils.generateKeyPairSync('ed25519').private;
  const writes: string[] = [];
  const failOn = { value: '' };
  // Paths are the server's absolute paths, `/` being `root`.
  const local = (p: string) => join(root, normalize(`/${p}`));
  const server = new Server({ hostKeys: [key] }, (client: Connection) => {
    client
      .on('authentication', (ctx) =>
        ctx.method === 'password' && ctx.password === password ? ctx.accept() : ctx.reject(['password']),
      )
      .on('ready', () =>
        client.on('session', (accept) =>
          accept().on('sftp', (acceptSftp) => {
            const sftp = acceptSftp();
            const handles = new Map<number, { fd: number; path: string }>();
            let next = 0;
            const status = (id: number, f: () => void) => {
              try {
                f();
                sftp.status(id, STATUS_CODE.OK);
              } catch {
                sftp.status(id, STATUS_CODE.FAILURE);
              }
            };
            const attrs = (path: string) => {
              const s = statSync(local(path));
              return { mode: s.mode, uid: 0, gid: 0, size: s.size, atime: 0, mtime: 0 };
            };
            sftp
              .on('REALPATH', (id, path) => {
                const p = normalize(path.startsWith('/') ? path : `/${path}`);
                sftp.name(id, [{ filename: p, longname: p, attrs: {} as never }]);
              })
              .on('STAT', (id, path) => {
                try {
                  sftp.attrs(id, attrs(path));
                } catch {
                  sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
                }
              })
              .on('OPEN', (id, path, flags) => {
                const mode = flagsToString(flags) ?? 'r';
                try {
                  const fd = openSync(local(path), mode);
                  const h = next++;
                  handles.set(h, { fd, path });
                  if (mode !== 'r') writes.push(path.replace(/^\//, ''));
                  const buf = Buffer.alloc(4);
                  buf.writeUInt32BE(h);
                  sftp.handle(id, buf);
                } catch {
                  sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
                }
              })
              .on('WRITE', (id, handle, offset, data) => {
                const h = handles.get(handle.readUInt32BE(0));
                if (!h || (failOn.value && h.path.includes(failOn.value))) {
                  // Cut the connection mid-transfer.
                  return client.end();
                }
                status(id, () => writeSync(h.fd, data, 0, data.length, offset));
              })
              .on('READ', (id, handle, offset, length) => {
                const h = handles.get(handle.readUInt32BE(0));
                if (!h) return sftp.status(id, STATUS_CODE.FAILURE);
                const buf = Buffer.alloc(length);
                const n = readSync(h.fd, buf, 0, length, offset);
                if (n === 0) sftp.status(id, STATUS_CODE.EOF);
                else sftp.data(id, buf.subarray(0, n));
              })
              .on('FSTAT', (id, handle) => {
                const h = handles.get(handle.readUInt32BE(0));
                if (!h) return sftp.status(id, STATUS_CODE.FAILURE);
                sftp.attrs(id, attrs(h.path));
              })
              .on('CLOSE', (id, handle) => {
                const h = handles.get(handle.readUInt32BE(0));
                handles.delete(handle.readUInt32BE(0));
                status(id, () => h && closeSync(h.fd));
              })
              .on('MKDIR', (id, path) => status(id, () => mkdirSync(local(path))))
              .on('REMOVE', (id, path) => status(id, () => rmSync(local(path))))
              .on('RENAME', (id, from, to) =>
                status(id, () => {
                  // As OpenSSH: SFTP v3 rename does not replace an existing file.
                  if (statSync(local(to), { throwIfNoEntry: false })) throw new Error('exists');
                  renameSync(local(from), local(to));
                }),
              );
          }),
        ),
      )
      .on('error', () => undefined);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    port: (server.address() as { port: number }).port,
    writes,
    failOn,
    close: () => new Promise((ok) => server.close(() => ok())),
  };
}
