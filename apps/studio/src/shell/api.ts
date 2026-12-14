import {
  type AiRequest,
  type AiResponse,
  type AiStatus,
  type Asset,
  type Check,
  type Diagnostic,
  type Entry,
  type EntryInput,
  type Message,
  type Site,
  t,
  tm,
} from '@ns/core';

/** Client of the development API (apps/studio/dev-server/api.ts). */
export class ApiError extends Error {
  readonly status: number;
  readonly diagnostics: Diagnostic[];
  constructor(status: number, message: string, diagnostics: Diagnostic[] = []) {
    super(message);
    this.status = status;
    this.diagnostics = diagnostics;
  }
}

const HEADERS = { 'x-ns-request': '1', 'content-type': 'application/json' };

async function call(input: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new ApiError(0, t('api.unreachable'));
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: Message; diagnostics?: Diagnostic[] };
    const message = body.error?.key ? tm(body.error) : t('api.error', { status: res.status });
    throw new ApiError(res.status, message, body.diagnostics);
  }
  return res;
}

export type ProjectSummary = { id: string; name: string; pages: number; updatedAt: string };
const project = (id: string, rest = '') => `./api/projects/${encodeURIComponent(id)}${rest}`;

export const listProjects = async () => (await (await call('./api/projects')).json()) as ProjectSummary[];

/** Creates a project from a site (template or import); the server assigns the id. */
export async function createProject(site: unknown) {
  const res = await call('./api/projects', { method: 'POST', headers: HEADERS, body: JSON.stringify(site) });
  return (await res.json()) as { id: string; missingMedia: number };
}

export async function getProject(id: string) {
  const res = await call(project(id));
  return { doc: (await res.json()) as unknown, etag: res.headers.get('etag') ?? '' };
}

/** Saves the site over the version `etag`; never overwrites a newer version (412). */
export async function saveProject(doc: Site, etag: string) {
  const res = await call(project(doc.id), {
    method: 'PUT',
    headers: { ...HEADERS, 'if-match': etag },
    body: JSON.stringify(doc),
  });
  return ((await res.json()) as { etag: string }).etag;
}

export const duplicateProject = async (id: string) =>
  (await (await call(project(id, '/duplicate'), { method: 'POST', headers: HEADERS })).json()) as {
    id: string;
  };

/** Moves the project to the server trash. */
export const deleteProject = async (id: string) =>
  void (await call(project(id), { method: 'DELETE', headers: HEADERS }));

/** URL prefix of a project's media in the Studio (exports use MEDIA_PATH). */
export const mediaBase = (projectId: string) => `/media/${projectId}/`;

/** Accepted by the media library (checked again by the server). */
export const MEDIA_ACCEPT =
  'image/png,image/jpeg,image/webp,image/avif,image/svg+xml,application/pdf,application/zip,.docx,.xlsx,.pptx,.woff2';
/** Types that browsers often leave empty, by extension. */
const OFFICE: Record<string, string> = {
  woff2: 'font/woff2',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Intrinsic size measured by the browser (images and SVG); null for other files. */
async function measure(file: File): Promise<{ width: number; height: number } | null> {
  if (file.type === 'image/svg+xml') {
    // Size from width/height, else from the viewBox (a browser reports 300×150 for a viewBox-only SVG).
    const root = /<svg\b[^>]*>/i.exec(await file.text())?.[0] ?? '';
    const num = (name: string) =>
      Number(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, 'i').exec(root)?.[1]);
    const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(root);
    const width = num('width') || Number(box?.[1]);
    const height = num('height') || Number(box?.[2]);
    if (width > 0 && height > 0)
      return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
    return { width: 300, height: 150 };
  }
  if (!file.type.startsWith('image/')) return null;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new ApiError(415, 'Image illisible');
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/** Sends a media to the project library; the server checks its type and content. */
export async function uploadMedia(projectId: string, file: File, alt = ''): Promise<Asset> {
  const type =
    file.type || OFFICE[file.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';
  const size = await measure(file);
  const query = new URLSearchParams({ name: file.name, ...(alt && { alt }) });
  if (size) for (const [k, v] of Object.entries(size)) query.set(k, String(v));
  const res = await call(project(projectId, `/media?${query}`), {
    method: 'POST',
    headers: { 'x-ns-request': '1', 'content-type': type },
    body: file,
  });
  return (await res.json()) as Asset;
}

/** Files of the project's media folder with their size in bytes (pre-export checks). */
export const listMediaSizes = async (projectId: string) =>
  new Map(
    Object.entries((await (await call(project(projectId, '/media?sizes'))).json()) as Record<string, number>),
  );

/** Files present in the project's media folder (missing-media detection). */
export const listMediaFiles = async (projectId: string) =>
  (await (await call(project(projectId, '/media'))).json()) as string[];

/** Static build running in the background (PU-01); its site is downloadable as a ZIP once done. */
export type BuildJob = {
  id: string;
  state: 'building' | 'done' | 'failed' | 'cancelled';
  /** Last lines of the build output. */
  log: string[];
  staticPath?: string;
  /** Downloadable at ./api/exports/<name>.zip. */
  staticDownload?: string;
};

export type ExportResult = {
  path: string;
  /** Archive name, downloadable at ./api/exports/<name>.tar.gz (hosted Studio, ADR-0015). */
  download?: string;
  build?: BuildJob;
  files: number;
  checks: Check[];
};

/** State of a static build; `cancel` stops it. */
export const buildState = async (id: string, cancel = false) =>
  (await (
    await call(`./api/builds/${id}`, cancel ? { method: 'DELETE', headers: HEADERS } : {})
  ).json()) as BuildJob;

/** Exports the site as edited (checked again by the server); `build` also starts the static build. */
export async function exportAstro(doc: Site, build = false) {
  const res = await call(project(doc.id, '/export'), {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ site: doc, build }),
  });
  return (await res.json()) as ExportResult;
}

/** Download URL of the project archive (site + media, SB-12). */
export const archiveUrl = (projectId: string) => project(projectId, '/archive');

/** Creates a project from an archive (media files checked like uploads). */
export async function importArchive(archive: unknown) {
  const res = await call('./api/projects/import', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(archive),
  });
  return (await res.json()) as { id: string; missingMedia: number };
}

/** Site template (CS-02): built-in, or saved from a project by the user. */
export type TemplateSummary = {
  id: string;
  name: string;
  description: string;
  pages: number;
  builtIn: boolean;
  /** Site language of the template. */
  lang?: string;
};

export const listTemplates = async () => (await (await call('./api/templates')).json()) as TemplateSummary[];

/** New project from a site template (pages, menus, header/footer, design system, media). */
export async function createFromTemplate(templateId: string, name: string) {
  const res = await call(`./api/templates/${encodeURIComponent(templateId)}/projects`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ name }),
  });
  return (await res.json()) as { id: string; missingMedia: number };
}

/** Saves the saved version of a project as a site template. */
export async function saveAsTemplate(projectId: string, name: string, description: string) {
  const res = await call(project(projectId, '/template'), {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ name, description }),
  });
  return (await res.json()) as { id: string };
}

export const deleteTemplate = async (id: string) =>
  void (await call(`./api/templates/${encodeURIComponent(id)}`, { method: 'DELETE', headers: HEADERS }));

/** State of the AI assistant on the server (never a key). */
export const aiStatus = async () => (await (await call('./api/ai/status')).json()) as AiStatus;

/** Asks the assistant through the server (which holds the keys and enforces the limits). */
export async function aiComplete(request: AiRequest) {
  const res = await call('./api/ai/complete', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(request),
  });
  return (await res.json()) as AiResponse;
}

/** A font of the Studio's catalog (ADR-0018): open-licensed, Latin subset, woff2. */
export type CatalogFont = {
  id: string;
  family: string;
  category: string;
  license: string;
  files: { file: string; weight: { min: number; max: number }; style: 'normal' | 'italic' }[];
};
export const listFonts = async () => (await (await call('./api/fonts')).json()) as CatalogFont[];
export const fontFileUrl = (file: string) => `./api/fonts/files/${file}`;

/** Copies a catalog font into the project's media; the caller adds the returned assets to the site. */
export async function addCatalogFont(projectId: string, font: string): Promise<Asset[]> {
  const res = await call(project(projectId, '/fonts'), {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ font }),
  });
  return (await res.json()) as Asset[];
}

/** Device preview on the local network (ADR-0027): one shared project, its address and QR code (SVG). */
export type LanShare = { projectId: string; url: string; qr: string };
export const lanStatus = async () =>
  (await (await call('./api/lan')).json()) as { available: boolean; share: LanShare | null };
export const startLan = async (projectId: string) =>
  (await (
    await call('./api/lan', { method: 'POST', headers: HEADERS, body: JSON.stringify({ projectId }) })
  ).json()) as LanShare;
export const stopLan = async () => void (await call('./api/lan', { method: 'DELETE', headers: HEADERS }));

/** Project whose current site is relayed to the devices, if any (set by the device preview dialog). */
let liveProject: string | null = null;
export const setLiveProject = (id: string | null) => {
  liveProject = id;
};
/** Sends the editor's site to the devices; silently skipped when its project is not shared. */
export function pushLive(doc: Site) {
  if (doc.id !== liveProject) return;
  void fetch(`./api/live/${encodeURIComponent(doc.id)}`, {
    method: 'PUT',
    headers: HEADERS,
    body: JSON.stringify(doc),
  }).catch(() => undefined);
}

/** SFTP publishing target (PU-05); its secret stays in the system keychain, `secret` says if one is saved. */
export type SftpTarget = {
  id?: string;
  name: string;
  host: string;
  port: number;
  username: string;
  auth: 'password' | 'key';
  keyPath?: string;
  remotePath: string;
  hostKey?: string;
  secret?: boolean;
};
/** A connection answers `ok`, or shows a server identity to accept. */
export type HostCheck =
  | { state: 'ok'; path?: string; plan?: PublishPlan }
  | { state: 'unknownHost' | 'changedHost'; hostKey: string };
export type PublishPlan = { upload: string[]; unchanged: number; removed: string[] };
export type PublishJob = {
  id: string;
  state: 'publishing' | 'done' | 'failed' | 'cancelled';
  progress?: { files: number; total: number; bytes: number; removed: number; unchanged: number };
  error?: Message;
};

const targets = (id: string, rest = '') => project(id, `/targets${rest}`);
const postJson = async <T>(url: string, body: unknown = {}) =>
  (await (await call(url, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) })).json()) as T;

/** Publishing exists in the desktop application only (ADR-0029). */
export const publishAvailable = async () =>
  ((await (await call('./api/publish')).json()) as { available: boolean }).available;
export const listTargets = async (projectId: string) =>
  (await (await call(targets(projectId))).json()) as SftpTarget[];
/** Saves a target; `secret`: a new one, `null` to remove it, absent to keep it. */
export const saveTarget = async (projectId: string, target: SftpTarget, secret?: string | null) =>
  (await (
    await call(targets(projectId), {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({ target, ...(secret !== undefined && { secret }) }),
    })
  ).json()) as SftpTarget;
export const deleteTarget = async (projectId: string, targetId: string) =>
  void (await call(targets(projectId, `/${targetId}`), { method: 'DELETE', headers: HEADERS }));
export const testTarget = (projectId: string, targetId: string) =>
  postJson<HostCheck>(targets(projectId, `/${targetId}/test`));
export const planPublish = (projectId: string, targetId: string, staticName: string) =>
  postJson<HostCheck>(targets(projectId, `/${targetId}/plan`), { static: staticName });
export const startPublish = (projectId: string, targetId: string, staticName: string, remove: boolean) =>
  postJson<PublishJob>(targets(projectId, `/${targetId}/publish`), { static: staticName, remove });
export const publishState = async (id: string, cancel = false) =>
  (await (
    await call(`./api/publishes/${id}`, cancel ? { method: 'DELETE', headers: HEADERS } : {})
  ).json()) as PublishJob;

/** Desktop application: system file dialogs (ADR-0029). Elsewhere, exports are downloaded. */
export const desktopFiles = async () =>
  ((await (await call('./api/desktop')).json()) as { files: boolean }).files;
/** Saves an export (its folder name) where the user chooses; null when the dialog is cancelled. */
export const saveExport = async (name: string) =>
  (await postJson<{ path: string | null }>(`./api/exports/${name}/save`)).path;
/** Shows a saved file in the Finder or the Explorer. */
export const revealFile = (path: string) => postJson<unknown>('./api/desktop/reveal', { path });
/** A private key file chosen in the system dialog; null when cancelled. */
export const pickKeyFile = async () => (await postJson<{ path: string | null }>('./api/desktop/key')).path;

/** Entries of a content collection (CO-07): saved one by one, outside the site's history. */
const entries = (projectId: string, collectionId: string, rest = '') =>
  project(projectId, `/collections/${encodeURIComponent(collectionId)}/entries${rest}`);
export const listEntries = async (projectId: string, collectionId: string) =>
  (await (await call(entries(projectId, collectionId))).json()) as Entry[];
/** Creates (`id` absent) or saves an entry. */
export const saveEntry = async (projectId: string, collectionId: string, input: EntryInput, id?: string) =>
  (await (
    await call(entries(projectId, collectionId, id ? `/${id}` : ''), {
      method: id ? 'PUT' : 'POST',
      headers: HEADERS,
      body: JSON.stringify(input),
    })
  ).json()) as Entry;
export const deleteEntry = async (projectId: string, collectionId: string, id: string) =>
  void (await call(entries(projectId, collectionId, `/${id}`), { method: 'DELETE', headers: HEADERS }));
/** Swaps an entry with its previous version. */
export const restoreEntry = (projectId: string, collectionId: string, id: string) =>
  postJson<Entry>(entries(projectId, collectionId, `/${id}/restore`));

/** Local MCP server (ADR-0033): settings and access keys; a key's secret is returned once, at creation. */
export type McpKey = {
  id: string;
  name: string;
  hint: string;
  projects: '*' | string[];
  permissions: string[];
  policy: 'apply' | 'propose';
  createdAt: string;
  expiresAt?: string;
  /** Written by the Studio into this client's configuration (MC-10). */
  client?: McpClientId;
};
export type McpClientId = 'claude-code' | 'codex';
export type McpStatus = {
  available: boolean;
  enabled: boolean;
  port: number;
  active: boolean;
  reason: 'portBusy' | 'restart' | null;
  url: string;
  desktop: boolean;
  /** Agents may open Chrome in the background to look at the pages (MC-08). */
  browser: boolean;
  keys: McpKey[];
  /** The clients the Studio connects in one click (MC-10). */
  clients: { id: McpClientId; name: string; detected: boolean }[];
};
export const mcpStatus = async () => (await (await call('./api/mcp')).json()) as McpStatus;
export const updateMcp = async (patch: { enabled?: boolean; port?: number; browser?: boolean }) =>
  (await (
    await call('./api/mcp', { method: 'PUT', headers: HEADERS, body: JSON.stringify(patch) })
  ).json()) as McpStatus;
export const createMcpKey = async (input: {
  name: string;
  projects: '*' | string[];
  permissions: string[];
  policy: 'apply' | 'propose';
  expiresAt?: string;
}) =>
  (await (
    await call('./api/mcp/keys', { method: 'POST', headers: HEADERS, body: JSON.stringify(input) })
  ).json()) as { key: McpKey; secret: string };
export const connectMcpClient = async (
  client: McpClientId,
  input: { permissions: string[]; policy: 'apply' | 'propose' },
) =>
  (await (
    await call(`./api/mcp/clients/${client}`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(input),
    })
  ).json()) as { key: McpKey };
export const revokeMcpKey = async (id: string) =>
  void (await call(`./api/mcp/keys/${encodeURIComponent(id)}`, { method: 'DELETE', headers: HEADERS }));

/** An agent's batch waiting for the designer (MC-06); `lines` are the changes, translated on display. */
export type AgentProposal = {
  id: string;
  by: string;
  label: string;
  reasons: ('policy' | 'removal' | 'manyRemovals' | 'unsavedChanges')[];
  lines: Message[];
  createdAt: string;
};
/** A project change announced to the open tabs (ADR-0033). */
export type ProjectEvent =
  | { type: 'changed'; by: string; label: string; commands: string[]; version: string }
  | { type: 'proposal'; id: string }
  | { type: 'proposalClosed'; id: string; accepted: boolean }
  | { type: 'browserRequest'; by: string }
  | { type: 'entries'; by: string; label: string };
export const projectEvents = (id: string, client: string) =>
  new EventSource(project(id, `/events?client=${encodeURIComponent(client)}`));
export const reportPresence = (id: string, client: string, dirty: boolean) =>
  call(project(id, '/presence'), {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ client, dirty }),
  }).then(
    () => undefined,
    () => undefined,
  );
export const listProposals = async (id: string) =>
  (await (await call(project(id, '/proposals'))).json()) as AgentProposal[];
export const decideProposal = async (id: string, proposalId: string, accept: boolean) =>
  (await (
    await call(project(id, `/proposals/${encodeURIComponent(proposalId)}`), {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ accept }),
    })
  ).json()) as { state: 'accepted' | 'refused' | 'failed'; error?: string };
