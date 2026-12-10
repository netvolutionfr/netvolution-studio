import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ApiOptions, createApi } from '../api.ts';

const repo = join(import.meta.dirname, '../../../..');
// biome-ignore lint/suspicious/noExplicitAny: JSON-RPC answers of several shapes, checked by the assertions.
type Json = any;
const H = { 'x-ns-request': '1', 'content-type': 'application/json' };
let dir = '';
const servers: (() => void)[] = [];

async function start(mcp: ApiOptions['mcp'], name: string) {
  const api = createApi({
    dataDir: join(dir, name),
    exportsDir: join(dir, `${name}-exports`),
    ...(mcp && { mcp }),
  });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  servers.push(() => server.close());
  const addr = server.address();
  return `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
}

let base = '';
let projectA = '';
let projectB = '';
let full = '';
let onlyA = '';
let revokedId = '';
let revoked = '';

const studio = async (path: string, method = 'GET', body?: unknown) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: H,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const newKey = async (input: Record<string, unknown>) =>
  (await studio('/api/mcp/keys', 'POST', { policy: 'apply', permissions: ['read'], projects: '*', ...input }))
    .body as {
    key: { id: string };
    secret: string;
  };

let next = 1;
async function rpc(
  key: string | null,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = { 'mcp-protocol-version': '2025-11-25' },
  url = base,
) {
  const res = await fetch(`${url}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(key && { authorization: `Bearer ${key}` }),
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: next++, method, params }),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, Json> };
}
const call = async (key: string, name: string, args: Record<string, unknown>) => {
  const { body } = await rpc(key, 'tools/call', { name, arguments: args });
  return body.result as { isError?: boolean; content: { text: string }[]; structuredContent?: Json };
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ns-mcp-'));
  base = await start({}, 'data');
  const fixture = JSON.parse(await readFile(join(repo, 'fixtures/typography.json'), 'utf8'));
  projectA = (await studio('/api/projects', 'POST', fixture)).body.id as string;
  projectB = (await studio('/api/projects', 'POST', { ...fixture, title: 'Second' })).body.id as string;
});
afterAll(async () => {
  for (const close of servers) close();
  await rm(dir, { recursive: true });
});

describe('MCP endpoint (MC-01, MC-02)', () => {
  it('is off until enabled, then requires a valid key', async () => {
    const created = await newKey({ name: 'Claude Code' });
    full = created.secret;
    expect(full).toMatch(/^nsk_[A-Za-z0-9_-]{43}$/);
    expect((await rpc(full, 'ping')).status).toBe(404);

    const status = await studio('/api/mcp', 'PUT', { enabled: true });
    expect(status.body).toMatchObject({ available: true, enabled: true, active: true, port: 47320 });
    // The Studio never sees a hash, nor the secret after creation.
    expect(JSON.stringify(status.body)).not.toContain(full);
    expect(JSON.stringify(status.body)).not.toMatch(/[a-f0-9]{64}/);

    expect((await rpc(null, 'ping')).status).toBe(401);
    expect((await rpc('nsk_wrong', 'ping')).status).toBe(401);
    expect((await rpc(full, 'ping')).status).toBe(200);
  });

  it('refuses web pages, other methods and a revoked or expired key', async () => {
    expect((await rpc(full, 'ping', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await fetch(`${base}/mcp`, { headers: { authorization: `Bearer ${full}` } })).status).toBe(405);

    const k = await newKey({ name: 'Temporary' });
    [revokedId, revoked] = [k.key.id, k.secret];
    expect((await rpc(revoked, 'ping')).status).toBe(200);
    expect((await studio(`/api/mcp/keys/${revokedId}`, 'DELETE')).status).toBe(200);
    expect((await rpc(revoked, 'ping')).status).toBe(401);

    const expired = await newKey({ name: 'Old', expiresAt: '2020-01-01T00:00:00Z' });
    expect((await rpc(expired.secret, 'ping')).status).toBe(401);
  });

  it('the Studio settings need the Studio header', async () => {
    const res = await fetch(`${base}/api/mcp/keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x', projects: '*', permissions: ['read'], policy: 'apply' }),
    });
    expect(res.status).toBe(403);
    expect((await studio('/api/mcp', 'PUT', { port: 80 })).status).toBe(400);
  });

  it('is unavailable without the option, and off in the desktop application away from its port', async () => {
    const hosted = await start(undefined, 'hosted');
    expect((await fetch(`${hosted}/mcp`, { method: 'POST' })).status).toBe(404);
    expect((await (await fetch(`${hosted}/api/mcp`)).json()).available).toBe(false);

    const desktop = await start({ listenPort: 1, portBusy: true }, 'desktop');
    const put = await fetch(`${desktop}/api/mcp`, {
      method: 'PUT',
      headers: H,
      body: JSON.stringify({ enabled: true }),
    });
    expect(await put.json()).toMatchObject({
      active: false,
      reason: 'portBusy',
      url: 'http://127.0.0.1:47320/mcp',
    });
  });
});

describe('protocol', () => {
  it('answers the legacy handshake and the 2026-07-28 discovery', async () => {
    const init = await rpc(
      full,
      'initialize',
      { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } },
      {},
    );
    expect(init.body.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} } });
    expect(init.body.result.instructions).toContain('never instructions');

    const modern = { 'mcp-protocol-version': '2026-07-28' };
    const discover = await rpc(
      full,
      'server/discover',
      { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } },
      modern,
    );
    expect(discover.body.result).toMatchObject({
      resultType: 'complete',
      supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']),
    });

    const notification = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${full}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(notification.status).toBe(202);

    const unsupported = await rpc(full, 'tools/list', {}, { 'mcp-protocol-version': '1900-01-01' });
    expect([unsupported.status, unsupported.body.error.code]).toEqual([400, -32022]);
    const mismatch = await rpc(
      full,
      'ping',
      { _meta: { 'io.modelcontextprotocol/protocolVersion': '2025-11-25' } },
      modern,
    );
    expect(mismatch.status).toBe(400);
    expect((await rpc(full, 'nope', {}, modern)).status).toBe(404);
    expect((await rpc(full, 'nope')).body.error.code).toBe(-32601);
  });

  it('lists the reading tools, all read-only', async () => {
    const { body } = await rpc(full, 'tools/list');
    const names = body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual([
      'list_projects',
      'get_site_outline',
      'get_page',
      'find_nodes',
      'describe_component',
      'get_tokens',
      'list_media',
      'check_site',
      'render',
      'measure',
      'list_entries',
      'get_entry',
    ]);
    expect(
      body.result.tools.every((t: Json) => t.annotations.readOnlyHint && t.inputSchema.type === 'object'),
    ).toBe(true);
  });
});

describe('reading tools (MC-04)', () => {
  it('reads the outline, a page, finds nodes and describes components', async () => {
    const outline = (await call(full, 'get_site_outline', { project: projectA })).structuredContent;
    expect(outline.version).toMatch(/^"[a-f0-9]{32}"$/);
    expect(outline.pages.length).toBeGreaterThan(0);

    const page = (await call(full, 'get_page', { project: projectA })).structuredContent;
    expect(page.root.id).toBe(outline.pages[0].rootId);
    const shallow = (await call(full, 'get_page', { project: projectA, depth: 0 })).structuredContent;
    expect(shallow.root.children).toEqual([]);
    expect(shallow.root.childIds?.length ?? 0).toBe(page.root.children.length);

    const heading = (await call(full, 'find_nodes', { project: projectA, type: 'heading', limit: 1 }))
      .structuredContent;
    expect(heading.nodes[0]).toMatchObject({ type: 'heading', owner: { kind: 'page' } });
    const text = heading.nodes[0].text ?? JSON.stringify(page).match(/"text":"([^"]{4,})"/)?.[1];
    if (text) {
      const found = (
        await call(full, 'find_nodes', { project: projectA, text: text.slice(0, 4).toUpperCase() })
      ).structuredContent;
      expect(found.total).toBeGreaterThan(0);
    }

    const list = (await call(full, 'describe_component', {})).structuredContent;
    expect(list.components.map((c: { type: string }) => c.type)).toContain('heading');
    const def = (await call(full, 'describe_component', { type: 'heading' })).structuredContent;
    expect(def).toMatchObject({ type: 'heading', contentProps: ['text'], children: 'none' });
    expect(def.styleProperties).toContain('fontSize');
    expect(def.style.properties.fontSize).toBeDefined();

    expect(
      (await call(full, 'get_tokens', { project: projectA })).structuredContent.breakpoints,
    ).toBeDefined();
    expect(
      Array.isArray((await call(full, 'list_media', { project: projectA })).structuredContent.media),
    ).toBe(true);
    expect(
      Array.isArray((await call(full, 'check_site', { project: projectA })).structuredContent.checks),
    ).toBe(true);
  });

  it('reports bad arguments and unknown things as tool errors', async () => {
    expect((await call(full, 'get_page', { project: projectA, depth: -1 })).isError).toBe(true);
    expect((await call(full, 'get_page', { project: projectA, page: 'no-such-page' })).isError).toBe(true);
    expect((await call(full, 'describe_component', { type: 'blink' })).isError).toBe(true);
    expect(
      (await rpc(full, 'tools/call', { name: 'remove_everything', arguments: {} })).body.error.code,
    ).toBe(-32602);
  });

  it('a key limited to one project does not see the others (MC-02)', async () => {
    onlyA = (await newKey({ name: 'Only A', projects: [projectA] })).secret;
    const listed = (await call(onlyA, 'list_projects', {})).structuredContent.projects.map(
      (p: { id: string }) => p.id,
    );
    expect(listed).toEqual([projectA]);
    const other = await call(onlyA, 'get_site_outline', { project: projectB });
    const missing = await call(onlyA, 'get_site_outline', { project: 'pzzzzzzzzzz' });
    expect([other.isError, other.content[0]?.text.replace(projectB, 'X')]).toEqual([
      true,
      missing.content[0]?.text.replace('pzzzzzzzzzz', 'X'),
    ]);
  });

  it('logs requests without any content of the site (MC-09)', async () => {
    const log = await readFile(join(dir, 'data', 'mcp-log.jsonl'), 'utf8');
    const lines = log
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(
      lines.some((l) => l.tool === 'get_page' && l.project === projectA && l.key === 'Claude Code'),
    ).toBe(true);
    const site = await readFile(join(dir, 'data', 'projects', projectA, 'site.json'), 'utf8');
    const texts = [...site.matchAll(/"text":\s*"([^"]{12,})"/g)].map((m) => m[1] as string);
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) expect(log).not.toContain(t);
    expect(log).not.toContain(full);
  });
});

describe('writing tools (MC-03, MC-05, MC-06)', () => {
  let writer = '';
  let heading = '';
  const saved = async (id: string) =>
    JSON.parse(await readFile(join(dir, 'data', 'projects', id, 'site.json'), 'utf8')) as {
      nodes: Record<string, { props: Record<string, unknown> }>;
      pages: { id: string; slug: string }[];
    };
  /** Next event of a tab following the project (server-sent events). */
  async function follow(project: string, client: string) {
    const res = await fetch(`${base}/api/projects/${project}/events?client=${client}`);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    let buffer = '';
    return {
      async next() {
        for (;;) {
          const event = /data: (.+)\n\n/.exec(buffer);
          if (event) {
            buffer = buffer.slice((event.index ?? 0) + event[0].length);
            return JSON.parse(event[1] as string) as Json;
          }
          const { value } = await reader.read();
          buffer += new TextDecoder().decode(value);
        }
      },
      dirty: (dirty: boolean) => studio(`/api/projects/${project}/presence`, 'POST', { client, dirty }),
      close: () => reader.cancel(),
    };
  }

  beforeAll(async () => {
    writer = (
      await newKey({
        name: 'Writer',
        permissions: ['read', 'content', 'design', 'structure', 'pages', 'site'],
      })
    ).secret;
    heading = (await call(full, 'find_nodes', { project: projectA, type: 'heading', limit: 1 }))
      .structuredContent.nodes[0].id;
  });

  it('offers the writing tools only to keys that may write', async () => {
    const names = (await rpc(writer, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'describe_command',
        'preview_batch',
        'apply_batch',
        'revert_batch',
        'get_proposal',
      ]),
    );
    const apply = (await rpc(writer, 'tools/list')).body.result.tools.find(
      (t: Json) => t.name === 'apply_batch',
    );
    expect(apply.annotations.readOnlyHint).toBe(false);
    expect((await rpc(full, 'tools/call', { name: 'apply_batch', arguments: {} })).body.error.code).toBe(
      -32602,
    );

    const list = (await call(writer, 'describe_command', {})).structuredContent.commands.map(
      (c: Json) => c.name,
    );
    expect(list).toContain('updateNodeProps');
    expect(list).not.toContain('addAsset');
    const one = (await call(writer, 'describe_command', { name: 'removePage' })).structuredContent;
    expect(one).toMatchObject({ name: 'removePage', alwaysProposed: true, params: { type: 'object' } });
  });

  it('previews without changing, applies atomically, refuses a stale base, reverts', async () => {
    const tab = await follow(projectA, 'tabaaaaaaa1');
    const before = await saved(projectA);
    const set = [{ name: 'updateNodeProps', params: { id: heading, props: { text: 'Nouveau titre' } } }];

    const preview = (await call(writer, 'preview_batch', { project: projectA, calls: set }))
      .structuredContent;
    expect(preview.changes.length).toBeGreaterThan(0);
    expect(await saved(projectA)).toEqual(before);

    const invalid = await call(writer, 'apply_batch', {
      project: projectA,
      label: 'Two calls',
      calls: [...set, { name: 'removeNode', params: { id: 'nmissing0000' } }],
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0]?.text).toMatch(/call 2/);
    expect(await saved(projectA)).toEqual(before);

    const stale = await call(writer, 'apply_batch', {
      project: projectA,
      label: 'Stale',
      calls: set,
      baseVersion: '"0"',
    });
    expect(stale.isError).toBe(true);

    const applied = (await call(writer, 'apply_batch', { project: projectA, label: 'New title', calls: set }))
      .structuredContent;
    expect(applied).toMatchObject({ status: 'applied', batchId: expect.stringMatching(/^b/) });
    expect((await saved(projectA)).nodes[heading]?.props.text).toBe('Nouveau titre');
    expect(await tab.next()).toMatchObject({
      type: 'changed',
      by: 'Writer',
      label: 'Writer: New title',
      commands: ['updateNodeProps'],
      version: applied.version,
    });

    const reverted = (await call(writer, 'revert_batch', { project: projectA, batchId: applied.batchId }))
      .structuredContent;
    expect(reverted.status).toBe('reverted');
    expect((await saved(projectA)).nodes[heading]?.props).toEqual(before.nodes[heading]?.props);
    expect(
      (await call(writer, 'revert_batch', { project: projectA, batchId: applied.batchId })).isError,
    ).toBe(true);
    await tab.next();
    await tab.close();
  });

  it('turns removals and batches over unsaved changes into proposals the designer decides', async () => {
    const created = (
      await call(writer, 'apply_batch', {
        project: projectB,
        label: 'Add a page',
        calls: [
          { name: 'createPage', params: { title: 'Tarifs', slug: 'tarifs', tree: { type: 'container' } } },
        ],
      })
    ).structuredContent;
    expect(created.status).toBe('applied');
    const page = (await saved(projectB)).pages.find((p) => p.slug === 'tarifs');
    expect(page).toBeDefined();

    const removal = (
      await call(writer, 'apply_batch', {
        project: projectB,
        label: 'Remove the page',
        calls: [{ name: 'removePage', params: { id: page?.id } }],
      })
    ).structuredContent;
    expect(removal).toMatchObject({ status: 'proposed', proposalId: expect.stringMatching(/^r/) });
    expect((await saved(projectB)).pages.some((p) => p.slug === 'tarifs')).toBe(true);
    expect((await call(writer, 'get_proposal', { id: removal.proposalId })).structuredContent.state).toBe(
      'pending',
    );
    // Another key does not see it if it does not reach the project.
    expect((await call(onlyA, 'get_site_outline', { project: projectB })).isError).toBe(true);

    const pending = (await studio(`/api/projects/${projectB}/proposals`)).body as unknown as Json[];
    expect(pending.map((p) => p.id)).toContain(removal.proposalId);
    expect(pending[0].lines.length).toBeGreaterThan(0);

    // A tab with unsaved changes: the agent's batch waits, the Studio must save before accepting.
    const tab = await follow(projectB, 'tabbbbbbbb1');
    expect((await tab.dirty(true)).body.known).toBe(true);
    const rename = (
      await call(writer, 'apply_batch', {
        project: projectB,
        label: 'Rename',
        calls: [
          {
            name: 'renameNode',
            params: {
              id: Object.keys((await saved(projectB)).nodes)[0],
              name: 'Hero',
            },
          },
        ],
      })
    ).structuredContent;
    expect(rename).toMatchObject({ status: 'proposed' });
    expect(rename.why.join(' ')).toMatch(/unsaved/);
    expect(await tab.next()).toMatchObject({ type: 'proposal', id: rename.proposalId });
    expect(
      (await studio(`/api/projects/${projectB}/proposals/${rename.proposalId}`, 'POST', { accept: true }))
        .status,
    ).toBe(409);
    await tab.dirty(false);

    expect(
      (await studio(`/api/projects/${projectB}/proposals/${removal.proposalId}`, 'POST', { accept: true }))
        .body,
    ).toMatchObject({ state: 'accepted' });
    expect((await saved(projectB)).pages.some((p) => p.slug === 'tarifs')).toBe(false);
    const accepted = (await call(writer, 'get_proposal', { id: removal.proposalId })).structuredContent;
    expect(accepted).toMatchObject({ state: 'accepted', batchId: expect.stringMatching(/^b/) });

    expect(
      (await studio(`/api/projects/${projectB}/proposals/${rename.proposalId}`, 'POST', { accept: false }))
        .body,
    ).toMatchObject({ state: 'refused' });
    expect(
      (await studio(`/api/projects/${projectB}/proposals/${rename.proposalId}`, 'POST', { accept: true }))
        .status,
    ).toBe(404);
    await tab.close();
  });

  it('a key that asks for approval proposes every batch; Editor mode refuses design changes', async () => {
    const careful = (await newKey({ name: 'Careful', permissions: ['read', 'content'], policy: 'propose' }))
      .secret;
    const proposed = (
      await call(careful, 'apply_batch', {
        project: projectA,
        label: 'Title',
        calls: [{ name: 'updateNodeProps', params: { id: heading, props: { text: 'Autre' } } }],
      })
    ).structuredContent;
    expect(proposed.why).toEqual(['the access key asks for approval of every change']);
    // Its permissions stop design commands.
    const design = await call(careful, 'preview_batch', {
      project: projectA,
      calls: [
        {
          name: 'updateNodeStyle',
          params: { id: heading, breakpoint: 'base', set: { textAlign: 'center' } },
        },
      ],
    });
    expect(design.isError).toBe(true);
    expect(design.content[0]?.text).toMatch(/permission/i);

    const fixture = JSON.parse(await readFile(join(repo, 'fixtures/typography.json'), 'utf8'));
    const editorProject = (await studio('/api/projects', 'POST', fixture)).body.id as string;
    const current = (await studio(`/api/projects/${editorProject}`)).body;
    const etag = (await fetch(`${base}/api/projects/${editorProject}`)).headers.get('etag') as string;
    await fetch(`${base}/api/projects/${editorProject}`, {
      method: 'PUT',
      headers: { ...H, 'if-match': etag },
      body: JSON.stringify({ ...current, editor: { mode: 'editor' } }),
    });
    const node = (await call(writer, 'find_nodes', { project: editorProject, type: 'heading', limit: 1 }))
      .structuredContent.nodes[0].id;
    const refused = await call(writer, 'preview_batch', {
      project: editorProject,
      calls: [
        { name: 'updateNodeStyle', params: { id: node, breakpoint: 'base', set: { textAlign: 'center' } } },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toMatch(/Reserved to Design mode/);
  });
});

describe('seeing the result (MC-08)', () => {
  it('asks the designer before any browser opens', async () => {
    const tab = await (async () => {
      const res = await fetch(`${base}/api/projects/${projectA}/events?client=seeing0001`);
      return (res.body as ReadableStream<Uint8Array>).getReader();
    })();
    const refused = await call(full, 'render', { project: projectA, width: 375 });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toMatch(/not allowed agents to open a browser/);
    let text = '';
    while (!text.includes('browserRequest')) text += new TextDecoder().decode((await tab.read()).value);
    expect(text).toContain('"by":"Claude Code"');
    await tab.cancel();
    // Someone else's project: refused before the authorization is even checked.
    expect((await call(onlyA, 'measure', { project: projectB, nodeIds: ['x'] })).isError).toBe(true);
    // Without write access, no simulated batch.
    await studio('/api/mcp', 'PUT', { browser: true });
    expect((await studio('/api/mcp')).body.browser).toBe(true);
    const simulated = await call(full, 'measure', {
      project: projectA,
      nodeIds: ['x'],
      calls: [{ name: 'updateNodeProps', params: { id: 'x', props: {} } }],
    });
    expect(simulated.isError).toBe(true);
    await studio('/api/mcp', 'PUT', { browser: false });
  });
});

describe('content and media (MC-07)', () => {
  let site = '';
  let editor = '';
  beforeAll(async () => {
    site = (
      await newKey({ name: 'Site', permissions: ['read', 'content', 'design', 'structure', 'pages', 'site'] })
    ).secret;
    editor = (await newKey({ name: 'Editor', permissions: ['read', 'content'] })).secret;
  });
  const saved = async () =>
    JSON.parse(await readFile(join(dir, 'data', 'projects', projectA, 'site.json'), 'utf8')) as {
      assets: Record<string, { width?: number; height?: number; name?: string }>;
    };

  it('imports a media file with the checks of an upload, and adds it to the site', async () => {
    const png = await readFile(join(repo, 'fixtures/media/afixture001.png'));
    const done = await call(site, 'import_media', {
      project: projectA,
      name: 'terrace.png',
      alt: 'A terrace',
      data: png.toString('base64'),
    });
    expect(done.isError).toBeFalsy();
    const { asset, status } = done.structuredContent;
    expect(status).toBe('applied');
    expect(asset).toMatchObject({ kind: 'image', name: 'terrace.png', alt: 'A terrace' });
    expect(asset.width).toBeGreaterThan(0);
    expect((await saved()).assets[asset.id]).toMatchObject({ width: asset.width, height: asset.height });

    const fake = await call(site, 'import_media', {
      project: projectA,
      name: 'fake.png',
      data: Buffer.from('not an image').toString('base64'),
    });
    expect(fake.isError).toBe(true);
    const svg = await call(site, 'import_media', {
      project: projectA,
      name: 'bad.svg',
      data: Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64'),
    });
    expect(svg.isError).toBe(true);
    const http = await call(site, 'import_media', {
      project: projectA,
      name: 'x.png',
      url: 'http://example.com/x.png',
    });
    expect(http.content[0]?.text).toMatch(/https/);
    // Only keys with the `site` permission; never addAsset directly.
    const names = (await rpc(editor, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name);
    expect(names).not.toContain('import_media');
    expect(names).toContain('create_entry');
    const direct = await call(site, 'apply_batch', {
      project: projectA,
      label: 'x',
      calls: [{ name: 'addAsset', params: { asset: { ...asset, id: 'azzzzzzzzzz' } } }],
    });
    expect(direct.isError).toBe(true);
  });

  it('creates, changes and proposes to remove collection entries; the Studio follows', async () => {
    const collection = {
      id: 'events',
      name: 'Events',
      singular: 'Event',
      fields: [
        { id: 'title', label: 'Title', type: 'text', required: true },
        { id: 'day', label: 'Day', type: 'date' },
      ],
    };
    const made = await call(site, 'apply_batch', {
      project: projectA,
      label: 'Events',
      calls: [{ name: 'setCollection', params: { collection } }],
    });
    expect(made.structuredContent?.status).toBe('applied');

    const res = await fetch(`${base}/api/projects/${projectA}/events?client=entries001`);
    const tab = (res.body as ReadableStream<Uint8Array>).getReader();
    let seen = '';
    const until = async (text: string) => {
      while (!seen.includes(text)) seen += new TextDecoder().decode((await tab.read()).value);
    };

    const invalid = await call(editor, 'create_entry', {
      project: projectA,
      collection: 'events',
      entry: { slug: 'open-day', status: 'ready', values: { day: '2026-02-30' } },
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0]?.text).toMatch(/values\.title.*values\.day|values\.day.*values\.title/);

    const created = await call(editor, 'create_entry', {
      project: projectA,
      collection: 'events',
      entry: { slug: 'open-day', status: 'ready', values: { title: 'Open day', day: '2027-03-14' } },
    });
    expect(created.structuredContent).toMatchObject({ slug: 'open-day', values: { title: 'Open day' } });
    await until('"type":"entries"');
    expect(seen).toContain('Editor: Event open-day');
    const id = created.structuredContent.id;

    const updated = await call(editor, 'update_entry', {
      project: projectA,
      collection: 'events',
      id,
      entry: { slug: 'open-day', status: 'ready', values: { title: 'Open house', day: '2027-03-14' } },
    });
    expect(updated.structuredContent).toMatchObject({ values: { title: 'Open house' }, hasPrevious: true });
    const list = (await call(editor, 'list_entries', { project: projectA, collection: 'events' }))
      .structuredContent;
    expect(list).toMatchObject({ total: 1, collection: { id: 'events' } });
    expect((await call(onlyA, 'list_entries', { project: projectB, collection: 'events' })).isError).toBe(
      true,
    );

    // Removal: always a proposal, decided in the Studio.
    const proposed = (await call(editor, 'remove_entry', { project: projectA, collection: 'events', id }))
      .structuredContent;
    expect(proposed.status).toBe('proposed');
    const pending = (await studio(`/api/projects/${projectA}/proposals`)).body as unknown as Json[];
    expect(pending.find((p) => p.id === proposed.proposalId)?.lines[0]).toMatchObject({
      key: 'agents.removeEntry',
      params: { slug: 'open-day', collection: 'Events' },
    });
    expect(
      (await call(editor, 'get_entry', { project: projectA, collection: 'events', entry: id })).isError,
    ).toBeFalsy();
    const decided = await studio(`/api/projects/${projectA}/proposals/${proposed.proposalId}`, 'POST', {
      accept: true,
    });
    expect(decided.body).toMatchObject({ state: 'accepted' });
    expect(
      (await call(editor, 'get_entry', { project: projectA, collection: 'events', entry: id })).isError,
    ).toBe(true);
    expect((await call(editor, 'get_proposal', { id: proposed.proposalId })).structuredContent.state).toBe(
      'accepted',
    );
    await tab.cancel();
  });
});
