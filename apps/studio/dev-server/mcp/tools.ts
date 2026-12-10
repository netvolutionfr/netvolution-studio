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
import { z } from 'zod';
import type { KeyPermission } from './keys.ts';

export type ProjectSummary = { id: string; name: string; mode: string; pages: number; updatedAt: string };

/** What a tool may reach; the server binds it to the key (its projects only). */
export type ToolContext = {
  listProjects(): Promise<ProjectSummary[]>;
  /** Throws `ToolError` for a project the key does not reach, as for a missing one. */
  loadProject(id: string): Promise<{ site: Site; version: string }>;
  checkProject(id: string): Promise<Check[]>;
};

/** A failure the agent can act on: returned as a tool result with `isError`, not a protocol error. */
export class ToolError extends Error {}

type Tool<S extends z.ZodObject = z.ZodObject> = {
  name: string;
  description: string;
  permission: KeyPermission;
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
      if (!root) {
        const found =
          page === undefined
            ? site.pages.find((p) => p.id === site.settings.homePageId)
            : site.pages.find((p) => p.id === page || p.slug === page.replace(/^\/+|\/+$/g, ''));
        if (!found) throw new ToolError(`No page "${page}". get_site_outline lists the pages.`);
        root = found.rootId;
      }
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

/** Tools a key may call. */
export const toolsFor = (permissions: readonly KeyPermission[]) =>
  TOOLS.filter((t) => permissions.includes(t.permission));

/** The MCP `Tool` shape. */
export const describeTool = (t: Tool) => {
  const { $schema: _, ...inputSchema } = z.toJSONSchema(t.input) as Record<string, unknown>;
  return { name: t.name, description: t.description, inputSchema, annotations: { readOnlyHint: true } };
};
