// Production server of the Studio (ADR-0015): the built application and the API on one port, for a
// container behind a reverse proxy that provides HTTPS and the access protection (CLAUDE §8). No
// authentication here: never expose this port directly to the Internet.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { aiConfigFromEnv } from './dev-server/ai/service.ts';
import { createApi } from './dev-server/api.ts';
import { createLan } from './dev-server/lan.ts';
import { stdioShell } from './dev-server/secrets.ts';

// Desktop application (ADR-0029): stdin/stdout carry the requests to the shell (keychain, file
// dialogs), so the server's own output goes to stderr. Publishing and saving to a chosen file exist
// only there.
const shell = process.env.NS_SECRETS === 'stdio' ? stdioShell(process.stdin, process.stdout) : undefined;
if (shell) console.log = console.error;

const repo = resolve(import.meta.dirname, '../..');
const root = resolve(import.meta.dirname, 'dist');
const dataDir = resolve(process.env.NS_DATA_DIR ?? join(repo, 'data'));
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 8080);
// Names under which the Studio is reached (DNS rebinding): local ones, plus the proxy's public name.
const allowedHosts = ['localhost', '127.0.0.1', '[::1]', ...(process.env.NS_ALLOWED_HOSTS ?? '').split(',')]
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

// Device preview on the local network (ADR-0027): only where the Studio runs on the designer's own
// machine (desktop application), never in the hosted container.
const lan =
  process.env.NS_LAN_PREVIEW === '1'
    ? createLan({
        api: (req, res) => api(req, res, () => void res.writeHead(404).end()),
        statics: (req, res) => void statics(req, res),
      })
    : undefined;

const api = createApi({
  dataDir,
  templatesDir: join(repo, 'templates'),
  fontsDir: join(repo, 'fonts'),
  exportsDir: resolve(process.env.NS_EXPORTS_DIR ?? join(dataDir, 'exports')),
  ai: aiConfigFromEnv(process.env, join(dataDir, 'ai-log.jsonl')),
  allowedHosts,
  ...(lan && { lan }),
  // Export dependencies bundled with the desktop application (ADR-0029, desktop/stage.ts).
  ...(shell && { secrets: shell.secrets, files: shell.files }),
  // Local MCP server (ADR-0033): only on the loopback, never in the hosted container. The desktop
  // application listens on the fixed port of the MCP settings when it could take it.
  ...(['127.0.0.1', 'localhost', '::1'].includes(host) && {
    mcp: shell ? { listenPort: port, portBusy: process.env.NS_MCP_PORT_BUSY === '1' } : {},
  }),
  ...(existsSync(join(repo, 'export-deps/node_modules')) && {
    buildDeps: join(repo, 'export-deps/node_modules'),
  }),
});

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'SAMEORIGIN',
};

/** The built files only (GET/HEAD), hashed assets cached for good, pages always revalidated. */
async function statics(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, HEADERS).end();
  let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(root, `.${path}`);
  if (!file.startsWith(root + sep)) return void res.writeHead(400, HEADERS).end();
  try {
    const content = await readFile(file);
    res.writeHead(200, {
      ...HEADERS,
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      // Hashed files of the Studio (Vite) and of the guide (Astro): cached for good.
      'cache-control': /^\/(assets|guide\/_astro)\//.test(path)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch {
    res.writeHead(404, HEADERS).end();
  }
}

createServer((req, res) => api(req, res, () => void statics(req, res))).listen(port, host, () =>
  console.log(`Netvolution Studio on http://${host}:${port}/ (data: ${dataDir})`),
);
