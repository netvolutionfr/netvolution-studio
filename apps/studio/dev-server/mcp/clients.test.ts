import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterAll, describe, expect, it } from 'vitest';
import { createApi } from '../api.ts';
import { ClientConfigError, editClaude, editCodex } from './clients.ts';

const entry = { url: 'http://127.0.0.1:47320/mcp', secret: 'nsk_secret' };

describe('Codex configuration (MC-10)', () => {
  const existing = `model = "gpt-5"

[mcp_servers.other]
command = "other"

[mcp_servers.netvolution-studio]
url = "http://127.0.0.1:1/mcp"
bearer_token_env_var = "NS_MCP_KEY"

[mcp_servers.netvolution-studio.env]
A = "1"

[projects."/tmp/x"]
trust_level = "trusted"
`;

  it('replaces our table and its sub-tables, keeps everything else', () => {
    const next = editCodex(existing, entry);
    const config = parse(next) as Record<string, Record<string, unknown>>;
    expect(config.mcp_servers?.['netvolution-studio']).toEqual({
      url: entry.url,
      http_headers: { Authorization: 'Bearer nsk_secret' },
    });
    expect(config.mcp_servers?.other).toEqual({ command: 'other' });
    expect(config.projects).toEqual({ '/tmp/x': { trust_level: 'trusted' } });
    expect(config.model).toBe('gpt-5');
  });

  it('removes our entry only', () => {
    const config = parse(editCodex(existing, null)) as Record<string, Record<string, unknown>>;
    expect(config.mcp_servers).toEqual({ other: { command: 'other' } });
    expect(config.projects).toBeDefined();
  });

  it('writes into an empty file', () => {
    expect(editCodex('', entry)).toBe(
      '[mcp_servers.netvolution-studio]\nurl = "http://127.0.0.1:47320/mcp"\nhttp_headers = { Authorization = "Bearer nsk_secret" }\n',
    );
  });

  it('leaves a file it cannot edit safely alone', () => {
    expect(() => editCodex('model = ', entry)).toThrow(ClientConfigError);
    // Our server defined by dotted keys, outside a table header: the edit would not be clean.
    expect(() => editCodex('mcp_servers.netvolution-studio.url = "x"\n', entry)).toThrow(ClientConfigError);
  });
});

describe('Claude Code configuration (MC-10)', () => {
  it('adds the user-scope server, drops same-name folder entries, keeps the rest', () => {
    const before = {
      numStartups: 3,
      mcpServers: { other: { type: 'stdio', command: 'x' } },
      projects: { '/a': { mcpServers: { 'netvolution-studio': { type: 'http' }, keep: {} } } },
    };
    const after = JSON.parse(editClaude(JSON.stringify(before), entry));
    expect(after.numStartups).toBe(3);
    expect(after.mcpServers).toEqual({
      other: { type: 'stdio', command: 'x' },
      'netvolution-studio': { type: 'http', url: entry.url, headers: { Authorization: 'Bearer nsk_secret' } },
    });
    expect(after.projects['/a'].mcpServers).toEqual({ keep: {} });
    expect(JSON.parse(editClaude(JSON.stringify(after), null)).mcpServers).toEqual(before.mcpServers);
  });

  it('refuses a file that is not a JSON object', () => {
    expect(() => editClaude('{', entry)).toThrow(ClientConfigError);
    expect(() => editClaude('[]', entry)).toThrow(ClientConfigError);
  });
});

describe('Connecting a client from the Studio (MC-10)', () => {
  let dir = '';
  let close = () => {};
  afterAll(async () => {
    close();
    await rm(dir, { recursive: true, force: true });
  });

  it('writes a working key, replaces it on reconnect, removes it on revoke', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ns-clients-'));
    const home = join(dir, 'home');
    await mkdir(join(home, '.codex'), { recursive: true });
    await writeFile(join(home, '.codex/config.toml'), 'model = "x"\n');
    const api = createApi({ dataDir: join(dir, 'data'), exportsDir: join(dir, 'exports'), mcp: { home } });
    const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    close = () => server.close();
    const addr = server.address();
    const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    const H = { 'x-ns-request': '1', 'content-type': 'application/json' };
    const studio = async (path: string, method = 'GET', body?: unknown) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: H,
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: await res.json() };
    };
    await studio('/api/mcp', 'PUT', { enabled: true });
    const tools = async (secret: string) =>
      (
        await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            authorization: `Bearer ${secret}`,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        })
      ).status;
    const written = async () => {
      type Config = { mcp_servers?: Record<string, { http_headers: { Authorization: string } }> };
      const config = parse(await readFile(join(home, '.codex/config.toml'), 'utf8')) as Config;
      return (
        config.mcp_servers?.['netvolution-studio']?.http_headers.Authorization.slice('Bearer '.length) ?? ''
      );
    };

    const status = (await studio('/api/mcp')).body;
    expect(status.clients).toEqual([
      { id: 'claude-code', name: 'Claude Code', detected: false },
      { id: 'codex', name: 'Codex', detected: true },
    ]);
    // Claude Code is not installed here: nothing is created.
    expect(
      (await studio('/api/mcp/clients/claude-code', 'POST', { permissions: ['read'], policy: 'apply' }))
        .status,
    ).toBe(409);

    const first = await studio('/api/mcp/clients/codex', 'POST', {
      permissions: ['design'],
      policy: 'apply',
    });
    expect(first.status).toBe(201);
    expect(first.body.key).toMatchObject({ name: 'Codex', client: 'codex', projects: '*' });
    const secret1 = await written();
    expect(await tools(secret1)).toBe(200);

    await studio('/api/mcp/clients/codex', 'POST', { permissions: ['read'], policy: 'apply' });
    const secret2 = await written();
    expect(secret2).not.toBe(secret1);
    expect(await tools(secret1)).toBe(401);
    expect(await tools(secret2)).toBe(200);
    const keys = (await studio('/api/mcp')).body.keys as { id: string; client?: string }[];
    expect(keys.filter((k) => k.client === 'codex')).toHaveLength(1);

    expect((await studio(`/api/mcp/keys/${keys[0]?.id}`, 'DELETE')).status).toBe(200);
    expect(await written()).toBe('');
    expect(await readFile(join(home, '.codex/config.toml'), 'utf8')).toBe('model = "x"\n');
    expect(await tools(secret2)).toBe(401);

    // A file the Studio cannot edit safely: left alone, and no key is left behind.
    await writeFile(join(home, '.codex/config.toml'), 'model = \n');
    const refused = await studio('/api/mcp/clients/codex', 'POST', {
      permissions: ['read'],
      policy: 'apply',
    });
    expect(refused.status).toBe(409);
    expect((await studio('/api/mcp')).body.keys).toEqual([]);
    expect(await readFile(join(home, '.codex/config.toml'), 'utf8')).toBe('model = \n');
  });
});
