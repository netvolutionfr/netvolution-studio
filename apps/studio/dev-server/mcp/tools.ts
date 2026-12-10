// Reading tools of the MCP server (MC-04, batch MCP-A). Pure functions of a loaded site: the server
// (index.ts) checks the key, its projects and the size of the answer.
import { registry } from '@ns/components/definitions';
import {
  type Check,
  type DocNode,
  EMPTY_TOKENS,
  type Site,
  STYLE_GROUPS,
  styleDeclsSchema,
  tm,
} from '@ns/core';
import type { Page } from 'playwright-core';
import { z } from 'zod';
import { commandList, describeCommand } from './batches.ts';
import { MAX_HEIGHT, measureScript } from './browser.ts';
import type { KeyPermission } from './keys.ts';

export type ProjectSummary = { id: string; name: string; mode: string; pages: number; updatedAt: string };

/** What a tool may reach; the server binds it to the key (its projects only). */
export type ToolContext = {
  listProjects(): Promise<ProjectSummary[]>;
  /** Throws `ToolError` for a project the key does not reach, as for a missing one. */
  loadProject(id: string): Promise<{ site: Site; version: string }>;
  checkProject(id: string): Promise<Check[]>;
  /** The key's permissions (`read` and the command permissions of ADR-0013). */
  permissions: readonly KeyPermission[];
  /** Writing (MC-05): bound to the key, which must reach the project. */
  preview(project: string, calls: Call[]): Promise<unknown>;
  apply(project: string, calls: Call[], label: string, baseVersion?: string): Promise<unknown>;
  revert(project: string, batchId: string): Promise<unknown>;
  proposal(id: string): unknown;
  /**
   * Seeing the result (MC-08): the page of the saved site, or of the site with `calls` applied, open in
   * the headless browser at `width`×`height`. Refused until the user allowed the browser.
   */
  withPage<T>(
    project: string,
    view: { page?: string | undefined; calls?: Call[] | undefined; width: number; height: number },
    work: (page: Page, info: { version: string; pageId: string }) => Promise<T>,
  ): Promise<T>;
};
type Call = { name: string; params: unknown };

/** A failure the agent can act on: returned as a tool result with `isError`, not a protocol error. */
export class ToolError extends Error {}

/** A result with images (MC-08): sent as MCP image content, `info` as text and structured content. */
export class ToolMedia {
  readonly info: Record<string, unknown>;
  readonly images: { data: string; mimeType: 'image/png' | 'image/jpeg' }[];
  constructor(info: ToolMedia['info'], images: ToolMedia['images']) {
    this.info = info;
    this.images = images;
  }
}

/** A page by id or address (slug, "" for the home page); the home page when absent. */
export function findPage(site: Site, page: string | undefined) {
  const found =
    page === undefined
      ? site.pages.find((p) => p.id === site.settings.homePageId)
      : site.pages.find((p) => p.id === page || p.slug === page.replace(/^\/+|\/+$/g, ''));
  if (!found) throw new ToolError(`No page "${page}". get_site_outline lists the pages.`);
  return found;
}

type Tool<S extends z.ZodObject = z.ZodObject> = {
  name: string;
  description: string;
  /** `write`: any command permission. */
  permission: KeyPermission | 'write';
  input: S;
  run(args: z.infer<S>, ctx: ToolContext): Promise<unknown>;
};
const tool = <S extends z.ZodObject>(t: Tool<S>) => t as unknown as Tool;

const projectArg = z.string().describe('Project id, from list_projects.');

/** A node and its subtree down to `depth` levels; deeper children are listed by id only. */
function subtree(site: Site, id: string, depth: number): unknown {
  const node = site.nodes[id];
  if (!node) return { id, missing: true };
  const { children, ...rest } = node;
  if (!children.length) return { ...rest, children: [] };
  return depth > 0
    ? { ...rest, children: children.map((c) => subtree(site, c, depth - 1)) }
    : { ...rest, children: [], childIds: children };
}

type Owner = { kind: 'page' | 'layout' | 'component'; id: string; name: string };
/** Owner (page, layout or shared component) and parent of every node reachable from a root. */
function ownership(site: Site) {
  const owner = new Map<string, Owner>();
  const parent = new Map<string, string>();
  const walk = (id: string, o: Owner) => {
    if (owner.has(id)) return;
    owner.set(id, o);
    for (const c of site.nodes[id]?.children ?? []) {
      parent.set(c, id);
      walk(c, o);
    }
  };
  for (const p of site.pages) walk(p.rootId, { kind: 'page', id: p.id, name: p.title });
  for (const l of site.layouts ?? []) walk(l.rootId, { kind: 'layout', id: l.id, name: l.name });
  for (const s of site.symbols ?? []) walk(s.rootId, { kind: 'component', id: s.id, name: s.name });
  return { owner, parent };
}

/** Every string inside a value (props: plain texts, rich runs, lists, links). */
function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const v of value) yield* strings(v);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) yield* strings(v);
}

const describeType = (type: string) => {
  const def = registry.get(type);
  if (!def)
    throw new ToolError(
      `Unknown component type "${type}". Call describe_component without a type to list them.`,
    );
  const styleProperties = [...new Set(def.styleGroups.flatMap((g) => STYLE_GROUPS[g]))];
  const schema = (s: z.ZodType) => {
    const { $schema: _, ...rest } = z.toJSONSchema(s, { unrepresentable: 'any' }) as Record<string, unknown>;
    return rest;
  };
  return {
    type: def.type,
    label: def.label,
    category: def.category,
    children: def.children,
    display: def.display,
    props: schema(def.props),
    defaults: def.defaults,
    fields: def.fields.map((f) => ({ kind: f.kind, prop: f.prop })),
    contentProps: def.content ?? [],
    styleProperties,
    style: schema(
      styleDeclsSchema.pick(
        Object.fromEntries(styleProperties.map((p) => [p, true])) as Partial<
          Record<keyof typeof styleDeclsSchema.shape, true>
        >,
      ),
    ),
  };
};

export const TOOLS: Tool[] = [
  tool({
    name: 'list_projects',
    description: 'Lists the projects this key may reach, most recently changed first.',
    permission: 'read',
    input: z.object({}),
    run: async (_, ctx) => ({ projects: await ctx.listProjects() }),
  }),
  tool({
    name: 'get_site_outline',
    description:
      'Outline of a site: settings, mode, breakpoints, pages (with their root node), layouts (header/footer), menus, shared components, collections, token names. Start here; `version` changes whenever the site is saved.',
    permission: 'read',
    input: z.object({ project: projectArg }),
    run: async ({ project }, ctx) => {
      const { site, version } = await ctx.loadProject(project);
      const tokens = site.tokens ?? EMPTY_TOKENS;
      return {
        id: site.id,
        name: site.name,
        version,
        mode: site.editor?.mode ?? 'designer',
        settings: site.settings,
        breakpoints: site.breakpoints,
        pages: site.pages,
        layouts: site.layouts ?? [],
        menus: site.menus ?? [],
        components: (site.symbols ?? []).map(({ params, ...s }) => ({
          ...s,
          params: params.map((p) => p.id),
        })),
        collections: site.collections ?? [],
        tokens: Object.fromEntries(
          Object.entries(tokens).map(([kind, values]) => [kind, Object.keys(values)]),
        ),
        media: Object.keys(site.assets).length,
        redirects: site.redirects?.length ?? 0,
        customCss: (site.customCss ?? '').length > 0,
      };
    },
  }),
  tool({
    name: 'get_page',
    description:
      'Tree of a page (by id or address) or of any node (`nodeId`: a layout or component root, or an element), with each node\'s type, name, props, style per breakpoint ("base" then breakpoint ids, desktop first), classes, animations, bindings and editable marks. Nodes below `depth` list only their `childIds`.',
    permission: 'read',
    input: z.object({
      project: projectArg,
      page: z.string().optional().describe('Page id or address (slug, "" for the home page).'),
      nodeId: z.string().optional().describe('Start from this node instead of a page.'),
      depth: z
        .number()
        .int()
        .min(0)
        .max(50)
        .optional()
        .describe('Levels of children to include (default 50).'),
    }),
    run: async ({ project, page, nodeId, depth = 50 }, ctx) => {
      const { site, version } = await ctx.loadProject(project);
      let root = nodeId;
      if (!root) root = findPage(site, page).rootId;
      if (!site.nodes[root]) throw new ToolError(`No node "${root}".`);
      return { version, root: subtree(site, root, depth) };
    },
  }),
  tool({
    name: 'find_nodes',
    description:
      'Finds elements by text (in their props, case-insensitive), type, name or custom class, across pages, layouts and shared components. Returns their id, type, name, parent and owner.',
    permission: 'read',
    input: z.object({
      project: projectArg,
      text: z.string().min(1).max(200).optional(),
      type: z.string().optional(),
      name: z.string().min(1).max(120).optional(),
      className: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional().describe('Default 50.'),
    }),
    run: async ({ project, text, type, name, className, limit = 50 }, ctx) => {
      const { site } = await ctx.loadProject(project);
      const { owner, parent } = ownership(site);
      const needle = text?.toLowerCase();
      const results: unknown[] = [];
      let total = 0;
      for (const [id, o] of owner) {
        const node = site.nodes[id] as DocNode;
        if (type && node.type !== type) continue;
        if (name && !node.name?.toLowerCase().includes(name.toLowerCase())) continue;
        if (className && !node.classes?.includes(className)) continue;
        let match: string | undefined;
        if (needle) {
          match = [...strings(node.props)].find((s) => s.toLowerCase().includes(needle));
          if (match === undefined) continue;
        }
        if (++total > limit) continue;
        results.push({
          id,
          type: node.type,
          ...(node.name && { name: node.name }),
          parentId: parent.get(id) ?? null,
          owner: o,
          ...(match !== undefined && { text: match.slice(0, 200) }),
        });
      }
      return { total, nodes: results };
    },
  }),
  tool({
    name: 'describe_component',
    description:
      'Without `type`: the component types. With `type`: its props (JSON Schema), defaults, allowed children, content props (editable in Editor mode) and the style properties it accepts with their value schema.',
    permission: 'read',
    input: z.object({ type: z.string().optional() }),
    run: async ({ type }) =>
      type
        ? describeType(type)
        : {
            components: registry.list().map((d) => ({
              type: d.type,
              label: d.label,
              category: d.category,
              children: d.children,
            })),
          },
  }),
  tool({
    name: 'get_tokens',
    description:
      'Design tokens of a site (colors, sizes, fonts, text styles) with their values, and its breakpoints. Styles refer to tokens rather than repeating values.',
    permission: 'read',
    input: z.object({ project: projectArg }),
    run: async ({ project }, ctx) => {
      const { site } = await ctx.loadProject(project);
      return { tokens: site.tokens ?? EMPTY_TOKENS, breakpoints: site.breakpoints };
    },
  }),
  tool({
    name: 'list_media',
    description:
      'Media library of a site: id, kind, name, tags, default alternative text, dimensions. Never the files.',
    permission: 'read',
    input: z.object({ project: projectArg }),
    run: async ({ project }, ctx) => {
      const { site } = await ctx.loadProject(project);
      return { media: Object.values(site.assets) };
    },
  }),
  tool({
    name: 'check_site',
    description:
      'Runs the checks of the Studio on the saved site (links, home page, SEO, accessibility, media): errors block an export, warnings do not.',
    permission: 'read',
    input: z.object({ project: projectArg }),
    run: async ({ project }, ctx) => ({
      checks: (await ctx.checkProject(project)).map((c) => ({
        severity: c.severity,
        code: c.code,
        message: tm(c.message, 'en'),
        path: c.path,
        ...(c.pageId && { pageId: c.pageId }),
      })),
    }),
  }),
];

const callsArg = z
  .array(
    z.object({
      name: z.string().describe('Command name (describe_command lists them).'),
      params: z.record(z.string(), z.unknown()).describe('Its parameters, as given by describe_command.'),
    }),
  )
  .min(1)
  .max(200)
  .describe('Commands applied in order, all or none.');
const labelArg = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .describe('What the batch does, in a few words: shown to the designer in the history.');

TOOLS.push(
  tool({
    name: 'describe_command',
    description:
      'Without `name`: the commands this key may use, with what they do. With `name`: its parameters (JSON Schema). Every change to a site is a batch of these commands.',
    permission: 'write',
    input: z.object({ name: z.string().optional() }),
    run: async ({ name }, ctx) => (name ? describeCommand(name) : { commands: commandList(ctx.permissions) }),
  }),
  tool({
    name: 'preview_batch',
    description:
      'Dry run of a batch on the saved site: the changes it would make, the ids it would create, or the first refused call and why. Nothing changes.',
    permission: 'write',
    input: z.object({ project: projectArg, calls: callsArg }),
    run: async ({ project, calls }, ctx) => ctx.preview(project, calls),
  }),
  tool({
    name: 'apply_batch',
    description:
      'Applies a batch to the saved site, atomically: all calls or none. The designer sees it at once in the Studio and can undo it. Some batches become a proposal the designer accepts or refuses (removals, unsaved changes in the Studio, keys that ask for approval): then call get_proposal. Pass `baseVersion` (from get_site_outline or get_page) to refuse the batch if the site changed meanwhile.',
    permission: 'write',
    input: z.object({
      project: projectArg,
      calls: callsArg,
      label: labelArg,
      baseVersion: z.string().optional(),
    }),
    run: async ({ project, calls, label, baseVersion }, ctx) => ctx.apply(project, calls, label, baseVersion),
  }),
  tool({
    name: 'revert_batch',
    description:
      'Restores the site as it was before a batch applied through MCP (its `batchId`), if nothing changed since.',
    permission: 'write',
    input: z.object({ project: projectArg, batchId: z.string() }),
    run: async ({ project, batchId }, ctx) => ctx.revert(project, batchId),
  }),
  tool({
    name: 'get_proposal',
    description:
      'State of a proposal: pending, accepted (with the new version, the batchId and the ids created), refused, or failed (with the reason).',
    permission: 'write',
    input: z.object({ id: z.string() }),
    run: async ({ id }, ctx) => ctx.proposal(id),
  }),
);

const viewArgs = {
  project: projectArg,
  page: z
    .string()
    .optional()
    .describe('Page id or address (slug, "" for the home page); default: the home page.'),
  width: z
    .number()
    .int()
    .min(320)
    .max(2560)
    .optional()
    .describe('Viewport width in CSS pixels (default 1280). The breakpoints apply below their maxWidth.'),
  calls: callsArg
    .optional()
    .describe('A batch to apply before looking, without saving it (needs write access).'),
};
const PNG_LIMIT = 1_500_000;

TOOLS.push(
  tool({
    name: 'render',
    description:
      "Screenshot of a page as published (the same rendering as the Studio canvas and the export), at a viewport width, or of one element (`nodeId`). With `calls`, shows the result of a batch before applying it. Needs Chrome or Edge on the computer and the designer's permission (asked by the Studio on the first call).",
    permission: 'read',
    input: z.object({
      ...viewArgs,
      nodeId: z.string().optional().describe('Only this element.'),
      fullPage: z
        .boolean()
        .optional()
        .describe(`The whole page height (at most ${MAX_HEIGHT} px) instead of the first screen.`),
      height: z.number().int().min(200).max(2000).optional().describe('Viewport height (default 900).'),
    }),
    run: async ({ project, page, width = 1280, height = 900, calls, nodeId, fullPage }, ctx) =>
      ctx.withPage(project, { page, calls, width, height }, async (p, info) => {
        const element = nodeId ? p.locator(`.ns-${nodeId}`).first() : null;
        if (element && !(await element.count()))
          throw new ToolError(`Element "${nodeId}" is not on this page (or not rendered at this width).`);
        const total = await p.evaluate(() => document.documentElement.scrollHeight);
        const clip = fullPage ? { x: 0, y: 0, width, height: Math.min(total, MAX_HEIGHT) } : undefined;
        const shoot = (type: 'png' | 'jpeg') => {
          const options = { type, ...(type === 'jpeg' && { quality: 80 }) } as const;
          return element
            ? element.screenshot(options)
            : p.screenshot({ ...options, ...(clip && { clip, fullPage: true }) });
        };
        let image = await shoot('png');
        let mimeType: 'image/png' | 'image/jpeg' = 'image/png';
        if (image.length > PNG_LIMIT) {
          image = await shoot('jpeg');
          mimeType = 'image/jpeg';
        }
        return new ToolMedia(
          {
            ...info,
            width,
            ...(nodeId ? { nodeId } : { height: clip?.height ?? height, pageHeight: total }),
            ...(calls && { simulated: true }),
          },
          [{ data: image.toString('base64'), mimeType }],
        );
      }),
  }),
  tool({
    name: 'measure',
    description:
      'Measures elements of a rendered page at a viewport width: box (x, y, width, height in CSS pixels, from the top of the page), margins, paddings, and computed display, font, line height, letter spacing, alignment, colors, radius and gap. Use it to check a change to the pixel, before (with `calls`) or after applying it.',
    permission: 'read',
    input: z.object({
      ...viewArgs,
      nodeIds: z.array(z.string()).min(1).max(50),
    }),
    run: async ({ project, page, width = 1280, calls, nodeIds }, ctx) =>
      ctx.withPage(project, { page, calls, width, height: 900 }, async (p, info) => ({
        ...info,
        width,
        ...(calls && { simulated: true }),
        elements: await p.evaluate(measureScript, nodeIds),
      })),
  }),
);

const WRITING = new Set(['apply_batch', 'revert_batch']);

/** Tools a key may call. */
export const toolsFor = (permissions: readonly KeyPermission[]) =>
  TOOLS.filter((t) =>
    t.permission === 'write' ? permissions.some((p) => p !== 'read') : permissions.includes(t.permission),
  );

/** The MCP `Tool` shape. */
export const describeTool = (t: Tool) => {
  const { $schema: _, ...inputSchema } = z.toJSONSchema(t.input) as Record<string, unknown>;
  return {
    name: t.name,
    description: t.description,
    inputSchema,
    annotations: WRITING.has(t.name)
      ? { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
      : { readOnlyHint: true },
  };
};
