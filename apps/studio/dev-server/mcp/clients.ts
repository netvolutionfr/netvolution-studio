// One-click connection of the usual MCP clients (09-mcp.md MC-10): the Studio writes the client's own
// configuration file with a new key, and takes the entry out again when the key is revoked. Each edit
// is checked by reading the file back: everything but our entry must be unchanged, otherwise the file
// is left as it was and the designer is told to add the server by hand.
import { randomBytes } from 'node:crypto';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'smol-toml';

export const SERVER = 'netvolution-studio';
export const CLIENTS = ['claude-code', 'codex'] as const;
export type ClientId = (typeof CLIENTS)[number];
export const CLIENT_NAMES: Record<ClientId, string> = { 'claude-code': 'Claude Code', codex: 'Codex' };

/** The file could not be read or edited safely: nothing was written. */
export class ClientConfigError extends Error {
  file: string;
  constructor(file: string) {
    super(`Cannot update ${file}`);
    this.file = file;
  }
}

/** Where each client keeps its configuration (user scope), on macOS, Windows and Linux alike. */
export function clientFiles(home: string, env: NodeJS.ProcessEnv = {}): Record<ClientId, string> {
  return {
    'claude-code': join(env.CLAUDE_CONFIG_DIR || home, '.claude.json'),
    codex: join(env.CODEX_HOME || join(home, '.codex'), 'config.toml'),
  };
}

const exists = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  );

async function save(file: string, text: string) {
  const mode = (await stat(file).catch(() => null))?.mode ?? 0o600;
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(tmp, text, { mode: mode & 0o777 });
  await rename(tmp, file);
}

// --- Codex: ~/.codex/config.toml, table [mcp_servers.netvolution-studio] -----------------------------

const OUR_TABLE = new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*("${SERVER}"|${SERVER})\\s*[\\].]`);

/** The text without our table and its sub-tables (a table runs to the next header line). */
function withoutCodexEntry(text: string) {
  const out: string[] = [];
  let skipping = false;
  for (const line of text.split('\n')) {
    if (/^\s*\[/.test(line)) skipping = OUR_TABLE.test(line);
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}$/, '\n\n');
}

/** The parsed configuration without our entry: what an edit must leave untouched. */
function others(config: Record<string, unknown>) {
  const servers = { ...(config.mcp_servers as Record<string, unknown> | undefined) };
  delete servers[SERVER];
  const { mcp_servers: _, ...rest } = config;
  return Object.keys(servers).length ? { ...rest, mcp_servers: servers } : rest;
}

export function editCodex(text: string, entry: { url: string; secret: string } | null, file = 'config.toml') {
  let before: Record<string, unknown>;
  try {
    before = parse(text);
  } catch {
    throw new ClientConfigError(file);
  }
  let next = withoutCodexEntry(text);
  if (entry) {
    const block = `[mcp_servers.${SERVER}]\nurl = ${JSON.stringify(entry.url)}\nhttp_headers = { Authorization = ${JSON.stringify(`Bearer ${entry.secret}`)} }\n`;
    next = `${next.trimEnd()}${next.trim() ? '\n\n' : ''}${block}`;
  }
  // Read back: our entry exactly as intended, everything else as it was.
  let after: Record<string, unknown>;
  try {
    after = parse(next);
  } catch {
    throw new ClientConfigError(file);
  }
  const ours = (after.mcp_servers as Record<string, unknown> | undefined)?.[SERVER];
  const expected = entry
    ? { url: entry.url, http_headers: { Authorization: `Bearer ${entry.secret}` } }
    : undefined;
  // smol-toml builds null-prototype tables: compare plain copies (dates become the same strings on both sides).
  const same = (a: unknown, b: unknown) =>
    isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), b ?? null);
  if (!same(ours, expected) || !same(others(after), JSON.parse(JSON.stringify(others(before)))))
    throw new ClientConfigError(file);
  return next;
}

// --- Claude Code: ~/.claude.json, mcpServers (user scope) -----------------------------------------

type ClaudeConfig = {
  mcpServers?: Record<string, unknown>;
  projects?: Record<string, { mcpServers?: Record<string, unknown> }>;
};

export function editClaude(
  text: string,
  entry: { url: string; secret: string } | null,
  file = '.claude.json',
) {
  let config: ClaudeConfig;
  try {
    config = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new ClientConfigError(file);
  }
  if (typeof config !== 'object' || config === null || Array.isArray(config))
    throw new ClientConfigError(file);
  // A server of the same name added by hand for one folder (local scope) would hide the user-scope one.
  for (const project of Object.values(config.projects ?? {})) delete project?.mcpServers?.[SERVER];
  const servers = { ...config.mcpServers };
  delete servers[SERVER];
  if (entry)
    servers[SERVER] = { type: 'http', url: entry.url, headers: { Authorization: `Bearer ${entry.secret}` } };
  return `${JSON.stringify({ ...config, mcpServers: servers }, null, 2)}\n`;
}

const EDIT = { 'claude-code': editClaude, codex: editCodex };

/** Writes (`entry`) or removes (`null`) our server in the client's configuration. */
export async function configureClient(
  file: string,
  client: ClientId,
  entry: { url: string; secret: string } | null,
) {
  const text = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return '';
    throw new ClientConfigError(file);
  });
  if (!text && !entry) return;
  await save(file, EDIT[client](text, entry, file));
}

/** A client counts as installed when its configuration folder or file exists. */
export const clientDetected = (file: string, client: ClientId) =>
  exists(client === 'codex' ? join(file, '..') : file);
