import {
  animationConfig,
  type Collection,
  collectionById,
  contentText,
  customCss,
  detailSeoFields,
  type Field,
  fieldAssets,
  isPicture,
  type ListQuery,
  linkHref,
  MEDIA_PATH,
  matchEntries,
  nodeBindings,
  nodeClassName,
  type Page,
  pageCount,
  pagePath,
  pageRoots,
  type Registry,
  type RenderContext,
  renderedPages,
  type Site,
  subtree,
  toCss,
  viewProps,
} from '@ns/core';

export type Files = Record<string, string | Uint8Array>;

const VIEW_NAME = /^[A-Z][A-Za-z0-9]{0,63}$/;
/** Values are emitted as JSON inside JSX expressions: valid JS, no template or markup escaping issues. */
const js = (value: unknown) => JSON.stringify(value);

/** Path of a page's files without extension: `index` for the home page, else its slug. */
export const pageFileBase = (slug: string) => slug || 'index';

/**
 * Sources of the published pages of a site (pure): per page, an Astro route,
 * its composition in explicit JSX and its stylesheet. `readView(type)` returns
 * the source of the component's view file, copied verbatim. Expects a site
 * validated by `loadSite`.
 */
export function generatePageFiles(
  site: Site,
  registry: Registry,
  readView: (type: string, file?: 'view.tsx' | 'island.ts') => string,
  /**
   * Ready entries by collection: the placeholders of the static props are computed with them, as in
   * the canvas; the pages read the entries themselves from `src/content/` at build time (CO-09).
   */
  entries?: RenderContext['entries'],
): Files {
  const files: Files = {};
  const usedTypes = new Map<string, string>();
  site = withNotFound(site);
  /** Raster images of the entries: their variants are generated once, for every page that lists them. */
  const entryImages = contentImages(site, entries);
  for (const page of site.pages.filter((p) => p.publish)) {
    const detail = page.detail ? collectionById(site, page.detail.collection) : undefined;
    if (page.detail && !detail) continue;
    // Static props: the placeholders of the bound nodes, as the canvas shows them without an entry.
    const ctx: RenderContext = { site, pageId: page.id, entries };
    const roots = pageRoots(site, page.id);
    const used = new Set<string>();
    /** Interactive components of the page: their island is loaded by this page only. */
    const islands = new Set<string>();
    /** Raster images of the page, optimized at build time by astro:assets (ADR-0010). */
    const images = new Set<string>();
    /** The paginated list of the page (CO-04), at most one. */
    let paginated: { collection: string; query: ListQuery } | undefined;
    let content = !!detail;
    /** `scope`: the collection and the JS variable of the entry the node is rendered with. */
    const emit = (id: string, depth: number, scope?: { collection: Collection; entry: string }): string => {
      const node = site.nodes[id];
      const def = node && registry.get(node.type);
      if (!node || !def) throw new Error(`Invalid site: node ${id}`);
      if (!VIEW_NAME.test(def.viewName)) throw new Error(`Invalid view name: ${def.viewName}`);
      used.add(def.viewName);
      if (def.island) islands.add(node.type);
      usedTypes.set(def.viewName, node.type);
      const pad = '  '.repeat(depth);
      const raster = def.fields
        .map((f) => (f.kind === 'asset' ? node.props[f.prop] : undefined))
        .find((id): id is string => typeof id === 'string' && site.assets[id]?.kind === 'image');
      if (raster) images.add(raster);
      // Media lists (gallery): each raster item gets its variants; the view prop has the field's
      // name and its items carry their media id as `asset`.
      const list = def.fields.find((f) => f.kind === 'assets');
      const listRasters = list
        ? fieldAssets(def, node.props)
            .map((r) => r.id)
            .filter((id) => site.assets[id]?.kind === 'image')
        : [];
      for (const id of listRasters) images.add(id);
      const props = js(viewProps(ctx, node, registry));
      let value = raster
        ? `{ ...${props}, ...media[${js(raster)}] }`
        : list && listRasters.length
          ? `((p) => ({ ...p, ${list.prop}: p.${list.prop}.map((im) => (media[im.asset] ? { ...im, ...media[im.asset], full: media[im.asset].src } : im)) }))(${props})`
          : props;
      // Bound properties: the entry's values, through the content runtime (as in the canvas).
      const bindings = scope ? nodeBindings(def, node, scope.collection) : [];
      if (scope && bindings.length)
        value = `bindView(${value}, ${js(bindings)}, collections[${js(scope.collection.id)}], ${scope.entry}, data)`;
      // A collection list repeats its item template for the entries it selects at build time (CO-04).
      const q = node.props as unknown as ListQuery;
      const collection =
        node.type === 'collection-list' && q.collection ? collectionById(site, q.collection) : undefined;
      const [template, emptyState] = node.children;
      if (collection && template) {
        content = true;
        const query: ListQuery = {
          collection: collection.id,
          sortBy: q.sortBy,
          sortDir: q.sortDir,
          limit: q.limit,
          filterField: q.filterField,
          filterOp: q.filterOp,
          filterValue: q.filterValue,
        };
        const pages = node.props.paginate === true && !page.detail;
        if (pages) paginated = { collection: collection.id, query };
        value = `{ ...${value}, pagination: ${pages ? `listPagination(${js(pagePath(page.slug))}, ${js(query)}, page, content)` : 'null'} }`;
        const v = `e${depth}`;
        const select = `selectEntries(collections[${js(collection.id)}], content[${js(collection.id)}] ?? [], ${js(query)}, entry, ${pages ? 'page' : '1'})`;
        const fallback = emit(emptyState ?? template, depth + 2, scope);
        const open = `<${def.viewName} className=${js(nodeClassName(node))} props={${value}}>`;
        return [
          `${pad}${open}`,
          `${pad}  {((list) =>`,
          `${pad}    list.length ? (`,
          `${pad}      list.map((${v}) => (`,
          `${pad}        <Fragment key={${v}.id}>`,
          emit(template, depth + 5, { collection, entry: v }),
          `${pad}        </Fragment>`,
          `${pad}      ))`,
          `${pad}    ) : (`,
          fallback,
          `${pad}    ))(${select})}`,
          `${pad}</${def.viewName}>`,
        ].join('\n');
      }
      const open = `<${def.viewName} className=${js(nodeClassName(node))} props={${value}}`;
      if (!node.children.length) return `${pad}${open} />`;
      const children = node.children.map((c) => emit(c, depth + 1, scope)).join('\n');
      return `${pad}${open}>\n${children}\n${pad}</${def.viewName}>`;
    };
    // The page's own nodes are bound to the entry of a detail page; the header and footer are not.
    const body = roots
      .map((r) =>
        emit(
          r,
          roots.length > 1 ? 3 : 2,
          detail && r === page.rootId ? { collection: detail, entry: 'entry' } : undefined,
        ),
      )
      .join('\n');
    const base = pageFileBase(page.slug);
    const depthOf = (path: string) => path.split('/').length;
    // src/page/a/b.tsx is as deep as the slug; the route of a detail or paginated page is one level deeper.
    const up = '../'.repeat(page.slug ? depthOf(page.slug) : 1);
    const route = detail
      ? `src/pages/${page.slug}/[slug].astro`
      : paginated
        ? `src/pages/${page.slug ? `${page.slug}/` : ''}[...page].astro`
        : `src/pages/${base}.astro`;
    const routeUp = '../'.repeat(depthOf(route) - 2);
    const title = page.seo?.title || page.title || site.name;

    const imageIds = [...images].sort();
    const contentMedia = content && entryImages.length > 0;
    const withMedia = imageIds.length > 0 || contentMedia;
    // Entrance animations: JSON data for the animation island (`<` escaped: never closes the script).
    const animations = animationConfig(site, roots);
    const animated = Object.keys(animations).length > 0;
    const animationJson = JSON.stringify(animations).replace(/</g, '\\u003c');
    const imports = imageIds.map(
      (id, i) => `import image${i} from '${routeUp}media/${site.assets[id]?.file}';`,
    );
    const origin = site.settings.siteUrl;
    const path = pagePath(page.slug);
    const fields = detail && page.detail ? detailSeoFields(detail, page.detail) : undefined;
    const front: string[] = detail
      ? [
          '// One page per entry of the collection, read from src/content/ (content.config.ts).',
          'export async function getStaticPaths() {',
          `  const entries = (await loadContent())[${js(detail.id)}] ?? [];`,
          '  return entries.map((entry) => ({ params: { slug: entry.slug }, props: { entry } }));',
          '}',
          'const { entry } = Astro.props;',
          'const content = await loadContent();',
          `const seo = entrySeo(collections[${js(detail.id)}], entry, ${js({ title: fields?.title?.id, description: fields?.description?.id, image: fields?.image?.id })}, ${js(site.settings.lang)});`,
          `const title = seo.title ?? entry.slug;`,
          `const description = seo.description;`,
          `const url = ${origin ? `${js(`${origin}${path}`)} + entry.slug + '/'` : 'undefined'};`,
          `const image = ${origin ? `shareImage(seo.image, ${js(origin)}) ?? ${js(staticImage(site, page))}` : 'undefined'};`,
        ]
      : paginated
        ? [
            `// The pages of the list: ${path}, then ${path}page/2/…`,
            'export async function getStaticPaths() {',
            `  const all = (await loadContent())[${js(paginated.collection)}] ?? [];`,
            `  const count = pageCount(matchEntries(collections[${js(paginated.collection)}], all, ${js(paginated.query)}).length, ${paginated.query.limit});`,
            '  return Array.from({ length: count }, (_, i) => ({',
            // biome-ignore lint/suspicious/noTemplateCurlyInString: a template literal of the generated code.
            '    params: { page: i ? `page/${i + 1}` : undefined },',
            '    props: { page: i + 1 },',
            '  }));',
            '}',
            'const { page } = Astro.props;',
            'const content = await loadContent();',
            `const title = ${js(title)};`,
            `const description = ${js(page.seo?.description)};`,
            `const url = ${origin ? `${js(origin)} + pagedPath(${js(path)}, page)` : 'undefined'};`,
            `const image = ${js(staticImage(site, page))};`,
          ]
        : [...(content ? ['const content = await loadContent();'] : []), `const title = ${js(title)};`];
    files[route] = [
      '---',
      `import Page from '${routeUp}page/${base}.tsx';`,
      `import '${routeUp}styles/${base}.css';`,
      ...(site.customCss ? [`import '${routeUp}styles/custom.css';`] : []),
      ...(imageIds.length ? [`import { responsive } from '${routeUp}lib/media.ts';`, ...imports] : []),
      ...(content
        ? [
            `import { ${[detail ? 'entrySeo' : '', paginated ? 'matchEntries, pageCount, pagedPath' : ''].filter(Boolean).join(', ') || 'type ContentEntry'} } from '${routeUp}lib/content.ts';`,
            `import { ${['collections', 'loadContent', detail ? 'shareImage' : ''].filter(Boolean).join(', ')} } from '${routeUp}lib/site.ts';`,
            ...(contentMedia ? [`import { contentMedia } from '${routeUp}lib/content-media.ts';`] : []),
          ]
        : []),
      '',
      ...front,
      ...(animated ? [`const animations = ${js(animationJson)};`] : []),
      ...(withMedia
        ? [
            '// WebP variants and srcset of the raster images, generated at build time.',
            'const media = {',
            ...(contentMedia ? ['  ...(await contentMedia()),'] : []),
            ...imageIds.map((id, i) => `  ${js(id)}: await responsive(image${i}),`),
            '};',
          ]
        : []),
      '---',
      '<!doctype html>',
      `<html lang=${js(site.settings.lang)}>`,
      '  <head>',
      '    <meta charset="utf-8" />',
      '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
      '    <title>{title}</title>',
      ...(detail || paginated ? dynamicHeadTags(site, page) : headTags(site, page, title)),
      '  </head>',
      '  <body>',
      `    <div id="ns-root"><Page${withMedia ? ' media={media}' : ''}${content ? ' content={content}' : ''}${detail ? ' entry={entry}' : ''}${paginated ? ' page={page}' : ''} /></div>`,
      ...(animated
        ? [
            '    <script type="application/json" id="ns-animations" is:inline set:html={animations}></script>',
            '    <script>',
            `      import { init } from '${routeUp}scripts/animate.ts';`,
            '      init();',
            '    </script>',
          ]
        : []),
      ...[...islands]
        .sort()
        .flatMap((type) => [
          '    <script>',
          `      import { init } from '${routeUp}scripts/${type}.ts';`,
          '      init();',
          '    </script>',
        ]),
      '  </body>',
      '</html>',
      '',
    ].join('\n');
    const media = 'Record<string, { src: string; srcSet: string; sizes: string }>';
    files[`src/page/${base}.tsx`] = [
      `// Generated by Netvolution Studio from page ${js(page.id)} of site ${js(site.id)} (schemaVersion ${site.schemaVersion}).`,
      `// The ns-<id> classes match the rules of src/styles/${base}.css.`,
      ...(content
        ? [
            "import { Fragment } from 'react';",
            `import { bindView, type ContentEntry, selectEntries } from '${up}lib/content.ts';`,
            `import { type Content, collections, listPagination, renderData } from '${up}lib/site.ts';`,
          ]
        : []),
      ...[...used].sort().map((n) => `import ${n} from '${up}components/${n}.tsx';`),
      '',
      content
        ? [
            'export default function Page({',
            '  media = {},',
            '  content,',
            '  entry,',
            '  page = 1,',
            `}: { media?: ${media}; content: Content; entry?: ContentEntry; page?: number }) {`,
            '  // Links, media and entries for the bound properties (src/lib/content.ts).',
            '  const data = renderData(content, media);',
          ].join('\n')
        : withMedia
          ? `export default function Page({ media }: { media: ${media} }) {`
          : 'export default function Page() {',
      '  return (',
      roots.length > 1 ? `    <>\n${body}\n    </>` : body,
      '  );',
      '}',
      '',
    ].join('\n');
    files[`src/styles/${base}.css`] = `${toCss(site, registry, roots).replaceAll('}', '}\n')}`;
  }
  // Project stylesheet (ADR-0023): the parser's output, in its cascade layer above the generated styles.
  const custom = customCss(site, MEDIA_PATH);
  if (custom) files['src/styles/custom.css'] = `${custom.replaceAll('}', '}\n')}`;
  if (Object.values(files).some((f) => typeof f === 'string' && f.includes('scripts/animate.ts'))) {
    files['src/scripts/animate.ts'] = readView('animations', 'island.ts');
  }
  for (const [name, type] of usedTypes) {
    files[`src/components/${name}.tsx`] = readView(type);
    if (registry.get(type)?.island) files[`src/scripts/${type}.ts`] = readView(type, 'island.ts');
  }
  // The entries always go with the site, listed or not: they are its data (reversibility).
  if (site.collections?.length) {
    Object.assign(files, contentFiles(site, entries, entryImages));
    files['src/lib/content.ts'] = readView('content-runtime');
  }
  if (Object.values(files).some((f) => typeof f === 'string' && /lib\/media\.ts|content-media\.ts/.test(f))) {
    files['src/lib/media.ts'] = RESPONSIVE;
  }
  return files;
}

/** Pages 2… of the paginated lists, for the sitemap (the pages themselves are built by Astro). */
function pagedPages(site: Site, entries: RenderContext['entries']): Page[] {
  return site.pages.flatMap((page) => {
    if (!page.publish || page.detail || page.seo?.index === false) return [];
    const list = subtree(site, page.rootId)
      .map((id) => site.nodes[id])
      .find((n) => n?.type === 'collection-list' && n.props.paginate === true);
    const q = list?.props as unknown as ListQuery | undefined;
    const collection = q?.collection ? collectionById(site, q.collection) : undefined;
    if (!q || !collection) return [];
    const count = pageCount(matchEntries(collection, entries?.[collection.id] ?? [], q).length, q.limit);
    return Array.from({ length: count - 1 }, (_, i) => ({
      ...page,
      slug: `${page.slug ? `${page.slug}/` : ''}page/${i + 2}`,
    }));
  });
}

/** Raster images held by the image fields of the entries, sorted. */
function contentImages(site: Site, entries: RenderContext['entries']): string[] {
  const ids = new Set<string>();
  for (const c of site.collections ?? [])
    for (const e of entries?.[c.id] ?? [])
      for (const f of c.fields) {
        const id = e.values[f.id];
        if (f.type === 'image' && typeof id === 'string' && site.assets[id]?.kind === 'image') ids.add(id);
      }
  return [...ids].sort();
}

/** Sharing image of a page as an absolute URL (Open Graph), when the site's origin is known. */
function staticImage(site: Site, page: Page): string | undefined {
  const asset = page.seo?.image ? site.assets[page.seo.image] : undefined;
  return asset && site.settings.siteUrl ? `${site.settings.siteUrl}/media/${asset.file}` : undefined;
}

/** Head of a page built per entry or per page of a list: `title`, `description`, `url`, `image` come from its frontmatter. */
function dynamicHeadTags(site: Site, page: Page): string[] {
  return [
    '    {description && <meta name="description" content={description} />}',
    '    {url && <link rel="canonical" href={url} />}',
    ...(page.seo?.index === false ? ['    <meta name="robots" content="noindex" />'] : []),
    '    <meta property="og:type" content="website" />',
    '    <meta property="og:title" content={title} />',
    '    {description && <meta property="og:description" content={description} />}',
    '    {url && <meta property="og:url" content={url} />}',
    `    <meta property="og:site_name" content={${js(site.name)}} />`,
    '    {image && <meta property="og:image" content={image} />}',
  ];
}

/** Zod schema (Astro content collections) of a field's value: required fields of ready entries are set. */
function fieldSchema(field: Field): string {
  const base = (() => {
    switch (field.type) {
      case 'text':
      case 'longText':
        return `z.string()${field.maxLength ? `.max(${field.maxLength})` : ''}`;
      case 'number':
        return `z.number()${field.min !== undefined ? `.min(${field.min})` : ''}${field.max !== undefined ? `.max(${field.max})` : ''}`;
      case 'boolean':
        return 'z.boolean()';
      case 'date':
        return 'z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/)';
      case 'dateTime':
        return 'z.string().regex(/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/)';
      case 'select':
        return `z.enum(${js(field.options.map((o) => o.value))})`;
      case 'richText':
        return 'z.array(z.array(z.looseObject({ text: z.string() })))';
      case 'link':
        return 'z.looseObject({ kind: z.enum(["url", "page", "asset", "entry"]) })';
      case 'image':
      case 'file':
      case 'reference':
        return 'z.string()';
    }
  })();
  const note =
    field.type === 'image' || field.type === 'file'
      ? ' // a media id (src/lib/site.ts)'
      : field.type === 'reference'
        ? ` // the id of an entry of "${field.collection}"`
        : '';
  return `${field.required ? base : `${base}.nullable()`},${note}`;
}

/**
 * The data side of the content collections (CO-09): the ready entries in `src/content/<collection>.json`,
 * their schemas in `src/content.config.ts`, the site data of the content runtime (`src/lib/site.ts`)
 * and the variants of the entries' pictures (`src/lib/content-media.ts`).
 */
export function contentFiles(
  site: Site,
  entries: RenderContext['entries'],
  images: readonly string[],
): Files {
  const collections = site.collections ?? [];
  const files: Files = {};
  for (const c of collections) {
    const list = (entries?.[c.id] ?? []).map((e) => ({
      id: e.id,
      slug: e.slug,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      fields: e.values,
    }));
    files[`src/content/${c.id}.json`] = `${JSON.stringify(list, null, 2)}\n`;
  }
  files['src/content.config.ts'] = [
    '// Generated by Netvolution Studio: the content collections of the site and the schema of their entries.',
    '// Entries are in src/content/<collection>.json; see README.md to add one by hand.',
    "import { defineCollection } from 'astro:content';",
    "import { file } from 'astro/loaders';",
    "import { z } from 'astro/zod';",
    '',
    'const entry = <T extends z.ZodRawShape>(fields: T) =>',
    '  z.object({',
    '    id: z.string().regex(/^e[a-z0-9]{10}$/),',
    '    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),',
    '    createdAt: z.string(),',
    '    updatedAt: z.string(),',
    '    fields: z.object(fields),',
    '  });',
    '',
    'export const collections = {',
    ...collections.flatMap((c) => [
      `  // ${c.name.replaceAll('\n', ' ')}`,
      `  ${js(c.id)}: defineCollection({`,
      `    loader: file(${js(`src/content/${c.id}.json`)}),`,
      '    schema: entry({',
      ...c.fields.map((f) => `      ${js(f.id)}: ${fieldSchema(f)}`),
      '    }),',
      '  }),',
    ]),
    '};',
    '',
  ].join('\n');
  const data = {
    lang: site.settings.lang,
    base: '',
    mediaBase: MEDIA_PATH,
    pages: Object.fromEntries(site.pages.filter((p) => p.publish).map((p) => [p.id, pagePath(p.slug)])),
    assets: Object.fromEntries(
      Object.values(site.assets)
        .filter((a) => a.kind !== 'font')
        .map((a) => [
          a.id,
          {
            kind: a.kind,
            file: a.file,
            ...(isPicture(a) && { width: a.width, height: a.height, ...(a.alt && { alt: a.alt }) }),
          },
        ]),
    ),
    details: Object.fromEntries(
      site.pages.flatMap((p) => (p.publish && p.detail ? [[p.detail.collection, pagePath(p.slug)]] : [])),
    ),
  };
  const shapes = Object.fromEntries(
    collections.map((c) => [
      c.id,
      {
        id: c.id,
        fields: c.fields.map((f) => ({
          id: f.id,
          type: f.type,
          ...(f.type === 'number' && f.decimals !== undefined && { decimals: f.decimals }),
          ...(f.type === 'select' && { options: f.options }),
        })),
      },
    ]),
  );
  files['src/lib/site.ts'] =
    `// Generated by Netvolution Studio: what the pages need to render the entries (CO-09).
import { getCollection } from 'astro:content';
import {
  type ContentCollection,
  type ContentEntry,
  type ListQuery,
  matchEntries,
  type Pagination,
  pageCount,
  pagination,
  type RenderData,
} from './content.ts';

/** Ready entries by collection id. */
export type Content = Record<string, ContentEntry[]>;

/** The fields of each collection, as the rendering needs them (schemas: src/content.config.ts). */
export const collections: Record<string, ContentCollection> = ${JSON.stringify(shapes, null, 2)};

/** Language, page addresses, media of the library and detail pages of the collections. */
const site = ${JSON.stringify(data, null, 2)};

type Stored = { id: string; slug: string; createdAt: string; updatedAt: string; fields: Record<string, unknown> };
let loaded: Promise<Content> | undefined;

/** The entries of every collection, read once from src/content/<collection>.json. */
export function loadContent(): Promise<Content> {
  loaded ??= Promise.all(
    Object.keys(collections).map(async (id) => {
      const list = (await getCollection(id as never)) as { data: Stored }[];
      const entries = list.map(({ data }) => ({ ...data, values: data.fields }));
      return [id, entries] as const;
    }),
  ).then((pairs) => Object.fromEntries(pairs));
  return loaded;
}

/** What the content runtime needs to turn the values of the entries into view props. */
export const renderData = (content: Content, media: RenderData['media'] = {}): RenderData => ({
  ...site,
  entries: content,
  media,
});

/** Navigation of the paginated list of a page; none when it holds a single page. */
export function listPagination(path: string, query: ListQuery, page: number, content: Content): Pagination | null {
  const collection = query.collection ? collections[query.collection] : undefined;
  const count = collection
    ? pageCount(matchEntries(collection, content[collection.id] ?? [], query).length, query.limit)
    : 1;
  return count > 1 ? pagination(path, page, count) : null;
}

/** Sharing image of an entry's page (absolute URL), from the media id of a field. */
export function shareImage(id: string | undefined, origin: string): string | undefined {
  const asset = id ? (site.assets as Record<string, { file: string }>)[id] : undefined;
  return asset ? \`\${origin}/media/\${asset.file}\` : undefined;
}
`;
  if (images.length)
    files['src/lib/content-media.ts'] = [
      '// Generated by Netvolution Studio: the pictures of the entries, optimized once at build time.',
      "import { responsive } from './media.ts';",
      ...images.map((id, i) => `import image${i} from '../media/${site.assets[id]?.file}';`),
      '',
      'let variants: Promise<Record<string, Awaited<ReturnType<typeof responsive>>>> | undefined;',
      '',
      '/** WebP variants and srcset of the pictures of the entries, by media id. */',
      'export function contentMedia() {',
      '  variants ??= (async () => ({',
      ...images.map((id, i) => `    ${js(id)}: await responsive(image${i}),`),
      '  }))();',
      '  return variants;',
      '}',
      '',
    ].join('\n');
  return files;
}

/** Id of the generated error page (`src/pages/404.astro`), never part of the site model. */
export const NOT_FOUND_ID = 'ns-404';

/**
 * The site plus its 404 page (SB-08): the shared header and footer around a message and a link to
 * the home page, shaped like the home page's root, in the site language. Not indexed, not in the sitemap.
 */
export function withNotFound(site: Site): Site {
  const text = contentText(site.settings.lang);
  const home = site.pages.find((p) => p.id === site.settings.homePageId);
  const root = home && site.nodes[home.rootId];
  const node = (id: string, type: string, props: Record<string, unknown>, children: string[] = []) => ({
    id,
    type,
    props: props as never,
    style: {},
    children,
  });
  return {
    ...site,
    pages: [
      ...site.pages,
      {
        id: NOT_FOUND_ID,
        title: text('content.notFound.title'),
        slug: '404',
        rootId: 'nnotfound00',
        publish: true,
        seo: { index: false },
      },
    ],
    nodes: {
      ...site.nodes,
      nnotfound00: {
        ...node('nnotfound00', root?.type ?? 'container', root?.props ?? { tag: 'main' }, [
          'nnotfoundh1',
          'nnotfoundtx',
          'nnotfoundbt',
        ]),
        style: root?.style ?? {},
      },
      nnotfoundh1: node('nnotfoundh1', 'heading', { level: 1, text: text('content.notFound.title') }),
      nnotfoundtx: node('nnotfoundtx', 'text', {
        content: [{ text: text('content.notFound.text') }],
      }),
      nnotfoundbt: node('nnotfoundbt', 'button', {
        label: text('content.notFound.home'),
        link: { kind: 'page', pageId: site.settings.homePageId },
        variant: 'primary',
      }),
    },
  };
}

/** SEO and sharing metadata of a page (SB-08); values go through JSON in Astro expressions, never raw. */
function headTags(site: Site, page: Page, title: string): string[] {
  const seo = page.seo ?? {};
  const origin = site.settings.siteUrl;
  const url = origin && page.id !== NOT_FOUND_ID ? `${origin}${pagePath(page.slug)}` : undefined;
  const canonical = seo.canonical || url;
  const image = seo.image ? site.assets[seo.image] : undefined;
  const tag = (html: string, value: string | undefined) =>
    value ? [`    ${html.replace('$', `{${js(value)}}`)}`] : [];
  return [
    ...tag('<meta name="description" content=$ />', seo.description),
    ...tag('<link rel="canonical" href=$ />', canonical),
    ...(seo.index === false ? ['    <meta name="robots" content="noindex" />'] : []),
    '    <meta property="og:type" content="website" />',
    ...tag('<meta property="og:title" content=$ />', title),
    ...tag('<meta property="og:description" content=$ />', seo.description),
    ...tag('<meta property="og:url" content=$ />', url),
    ...tag('<meta property="og:site_name" content=$ />', site.name),
    // Open Graph needs absolute URLs: the sharing image is only declared with the site's origin.
    ...tag(
      '<meta property="og:image" content=$ />',
      image && origin ? `${origin}/media/${image.file}` : undefined,
    ),
  ];
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One quoted nginx argument: no directive delimiter, comment or variable interpolation. */
const nginxArgument = (s: string) => `"${s.replaceAll('\\', '%5C').replaceAll('$', '%24')}"`;

/**
 * Site-level files (SB-08, SB-10, SB-12): sitemap and robots.txt, redirects (Astro configuration and
 * documented host configurations), media inventory.
 */
export function siteFiles(site: Site, entries?: RenderContext['entries']): Files {
  const origin = site.settings.siteUrl;
  const indexed = [
    ...renderedPages(site, entries)
      .map((r) => r.page)
      .filter((p) => p.seo?.index !== false),
    ...pagedPages(site, entries),
  ];
  const redirects = (site.redirects ?? []).map((r) => ({
    from: r.from,
    to: linkHref(r.to, site, '', MEDIA_PATH, entries),
    status: r.permanent ? 301 : 302,
  }));
  const internal = redirects.filter((r) => r.to.startsWith('/'));
  const files: Files = {
    'public/robots.txt': `User-agent: *\nAllow: /\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`,
    // Apache (most shared hosts): the error page, and the redirects below (PU-02).
    'public/.htaccess': 'ErrorDocument 404 /404.html\n',
    'astro.config.mjs': [
      "import react from '@astrojs/react';",
      "import { defineConfig } from 'astro/config';",
      '',
      '// React components are rendered at build time only (no client: directive), so no JavaScript is shipped.',
      '// CSS is published as generated (already compact): minifying could rewrite values the Studio shows (fidelity).',
      ...(internal.length
        ? [
            '// Internal redirects: static builds get a page that redirects (meta refresh); see redirects/README.md.',
          ]
        : []),
      `export default defineConfig(${JSON.stringify(
        {
          ...(origin && { site: origin }),
          vite: { build: { cssMinify: false } },
          ...(internal.length && {
            redirects: Object.fromEntries(
              internal.map((r) => [r.from, { status: r.status, destination: r.to }]),
            ),
          }),
        },
        null,
        2,
      ).replace(/^\{/, '{\n  integrations: [react()],')});`,
      '',
    ].join('\n'),
  };
  if (origin) {
    files['public/sitemap.xml'] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...indexed.map((p) => `  <url><loc>${xml(`${origin}${pagePath(p.slug)}`)}</loc></url>`),
      '</urlset>',
      '',
    ].join('\n');
  }
  if (redirects.length) {
    files['public/_redirects'] = `${redirects.map((r) => `${r.from} ${r.to} ${r.status}`).join('\n')}\n`;
    files['redirects/nginx.conf'] = `${redirects
      .map((r) => `location = ${r.from} { return ${r.status} ${nginxArgument(r.to)}; }`)
      .join('\n')}\n`;
    files['public/.htaccess'] =
      `ErrorDocument 404 /404.html\n${redirects.map((r) => `Redirect ${r.status} ${r.from} ${r.to}`).join('\n')}\n`;
    files['redirects/README.md'] = [
      '# Redirects',
      '',
      'A static site cannot enforce an HTTP redirect on its own: it depends on the server or the host.',
      '',
      '- `public/_redirects`: Netlify, Cloudflare Pages; copied to the root of `dist/` by the build.',
      '- `public/.htaccess`: Apache (`mod_alias`); copied to the root of `dist/` by the build.',
      '- `nginx.conf`: directives to include in the `server` block.',
      '',
      'Internal redirects are also declared in `astro.config.mjs`: for each one, the build produces a page',
      'that redirects the browser (`meta refresh`), useful when the server cannot be configured.',
      '',
      '| From | To | Status |',
      '|---|---|---|',
      ...redirects.map((r) => `| \`${r.from}\` | \`${r.to}\` | ${r.status} |`),
      '',
    ].join('\n');
  }
  const media = Object.values(site.assets);
  files['MEDIA.md'] = [
    '# Media inventory',
    '',
    media.length
      ? 'Originals in `src/media/` (images optimized at build time) or `public/media/` (SVG, files, fonts, sharing images).'
      : 'No media.',
    '',
    ...(media.length
      ? [
          '| File | Type | Name | Default alternative text, or font and license | Dimensions or size |',
          '|---|---|---|---|---|',
          ...media.map((a) => {
            const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
            const about =
              a.kind === 'font'
                ? `${a.family} ${a.weight.min === a.weight.max ? a.weight.min : `${a.weight.min}–${a.weight.max}`} ${a.style}${a.license ? ` — ${a.license}` : ''}`
                : isPicture(a)
                  ? (a.alt ?? '')
                  : '—';
            const size = isPicture(a) ? `${a.width}×${a.height}` : `${a.size} bytes`;
            return `| \`${a.file}\` | ${a.kind} | ${cell(a.name ?? '')} | ${cell(about)} | ${size} |`;
          }),
        ]
      : []),
    '',
  ].join('\n');
  return files;
}

/** Copied into exports using raster images: responsive WebP variants through astro:assets. */
const RESPONSIVE = `import type { ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';

/** Width-based WebP variants of a raster image, generated at build time; the original stays in src/media/. */
export async function responsive(src: ImageMetadata) {
  const widths = [...new Set([480, 960, 1600, src.width])].filter((w) => w <= src.width);
  const sizes = \`(max-width: \${src.width}px) 100vw, \${src.width}px\`;
  const image = await getImage({ src, widths, sizes, format: 'webp' });
  return { src: image.src, srcSet: image.srcSet.attribute, sizes };
}
`;

export const readme = (site: Site, entries?: RenderContext['entries']) => `# ${site.name || site.id}

Static site generated by Netvolution Studio. A standard [Astro](https://astro.build) project, with no dependency on the Studio.

## Requirements

Node.js 22.12 or later.

## Commands

\`\`\`sh
npm ci            # installs the exact versions of package-lock.json (do not use --omit=optional)
npm run build     # builds the static site into dist/
npm run preview   # serves dist/ locally
\`\`\`

## Deployment

Copy the content of \`dist/\` to any static web server (Apache, nginx, Netlify, Cloudflare Pages, GitHub Pages…).
Only the pages with an interactive component load a small script; the rest is HTML and CSS.

- \`public/robots.txt\` and \`public/sitemap.xml\` (when the site URL is set) are copied to the root of \`dist/\`.
- \`dist/404.html\` is the error page: declare it to the server (\`dist/.htaccess\` does it for Apache,
  \`error_page 404 /404.html;\` for nginx; automatic on Netlify and Cloudflare Pages).
- Redirects: \`public/_redirects\` (Netlify, Cloudflare Pages) and \`public/.htaccess\` (Apache) are copied to
  \`dist/\`; for nginx and the details, see \`redirects/README.md\` if it exists.
- \`MEDIA.md\` lists the media of the site.

## Structure

Each page has three files with the same name (\`index\` for the home page, else the page address):

- \`src/pages/<page>.astro\`: the route and the HTML document.
- \`src/page/<page>.tsx\`: the composition of the page (components and properties).
- \`src/styles/<page>.css\`: its styles; the \`ns-<id>\` classes target each element, the \`max-width\` media queries hold the responsive variants. They are in the \`ns\` CSS layer.

Shared by all pages:

- \`src/components/\`: the components, rendered to HTML at build time (React is not sent to the browser).
- \`src/scripts/\`: the JavaScript islands of the interactive components (tabs, video…) and of the entrance animations (\`animate.ts\`, Web Animations API), loaded only by the pages that use them; without JavaScript or with reduced motion, the content stays visible and still.
- \`src/styles/custom.css\` (if it exists): the project stylesheet, written in the Studio, in the \`ns-custom\` CSS layer, which wins over the generated styles; it targets the custom classes of the elements.
- \`src/media/\`: the original images, optimized at build time by \`astro:assets\` (WebP variants of 480, 960 and 1600 px, \`srcset\`) through \`src/lib/media.ts\`.
- \`public/media/\`: the SVG and downloadable files, copied as they are.

## Pages

${renderedPages(site, entries)
  .map(
    ({ page: p, entry }) =>
      `- \`/${p.slug}\`: ${p.title || '(untitled)'}${entry ? ` (${entry.collection.singular})` : ''}`,
  )
  .join('\n')}
${contentDoc(site, entries)}${formsDoc(site)}${tokensDoc(site)}`;

/** Content collections (CO-09): where the entries are, and how to add one without the Studio. */
function contentDoc(site: Site, entries?: RenderContext['entries']) {
  const collections = site.collections ?? [];
  if (!collections.length) return '';
  const rows = collections.map((c) => {
    const detail = site.pages.find((p) => p.publish && p.detail?.collection === c.id);
    return `| \`${c.id}\` | ${c.name.replaceAll('|', '\\|')} | ${(entries?.[c.id] ?? []).length} | ${detail ? `\`${pagePath(detail.slug)}<slug>/\`` : '—'} |`;
  });
  return `
## Content

The entries of the collections (products, articles…) are data, read by the pages at build time with Astro's
[content collections](https://docs.astro.build/en/guides/content-collections/):

- \`src/content/<collection>.json\`: the ready entries, one object each (\`id\`, \`slug\`, dates, \`fields\`).
- \`src/content.config.ts\`: the schema of each collection; \`npm run build\` stops on an entry that does not match it.
- \`src/lib/content.ts\`: how values are shown (numbers and dates in the site language, filters, sort, pages);
  \`src/lib/site.ts\`: the fields of the collections, the pages and the media they refer to.
- \`data/content.sqlite\`: the same entries as a SQLite database, for other tools; never part of the static site.

| Collection | Name | Entries | Page of an entry |
|---|---|---|---|
${rows.join('\n')}

To add an entry by hand: copy an object in \`src/content/<collection>.json\`, give it a new \`id\` (\`e\` and 10 lowercase
letters or digits) and a new \`slug\` (the end of its address), change its \`fields\`, then \`npm run build\`. A picture
field holds a media id: use one of the pictures listed in \`src/lib/content-media.ts\` (those of the entries exported
with the site). Lists of entries and their pages (\`…/page/2/\`) follow; the sitemap (\`public/sitemap.xml\`) is
written at export time and does not.
`;
}

/** Contact forms (ADR-0026): where they send, and how to change it without the Studio. */
function formsDoc(site: Site) {
  const forms = site.pages
    .filter((p) => p.publish)
    .flatMap((page) =>
      pageRoots(site, page.id)
        .flatMap((r) => subtree(site, r))
        .flatMap((id) => {
          const node = site.nodes[id];
          if (node?.type !== 'form') return [];
          const fields = subtree(site, id).flatMap((f) =>
            site.nodes[f]?.type === 'form-field' ? [`\`${String(site.nodes[f]?.props.name)}\``] : [],
          );
          const hidden = (node.props.hidden as { name: string }[]).map((h) => `\`${h.name}\``);
          return [
            `| \`/${page.slug}\` | ${String(node.props.action) || '(not set)'} | ${fields.join(', ')} | ${hidden.join(', ') || '—'} |`,
          ];
        }),
    );
  if (!forms.length) return '';
  return `
## Forms

Forms are standard HTML \`<form method="post">\` elements, without JavaScript: the browser checks the fields, then
sends the data to the **sending address**, which does the rest (email, storage, spam protection). The site itself
sends no email. The address comes from a form service, for example:

- [Formspree](https://formspree.io): \`https://formspree.io/f/<id>\`;
- [Web3Forms](https://web3forms.com): \`https://api.web3forms.com/submit\`, with an \`access_key\` hidden field;

or from a script of the host or the agency. To change it without the Studio: \`action\` prop of the \`Form\` component
in \`src/page/<page>.tsx\`, then \`npm run build\`.

The address and the hidden fields are **public** (in the HTML of the pages): never put a secret there. The choice of
the service determines how personal data is processed (GDPR: processor, data location).

| Page | Sending address | Fields | Hidden fields |
|---|---|---|---|
${forms.join('\n')}
`;
}

/** Design tokens are CSS custom properties declared in each page's stylesheet (\`:root\`). */
function tokensDoc(site: Site) {
  const t = site.tokens;
  if (!t) return '';
  const cell = (label: string) => label.replaceAll('|', '\\|');
  const rows = [
    ...Object.entries(t.colors).map(([id, c]) => `| \`--ns-color-${id}\` | ${cell(c.label)} |`),
    ...Object.entries(t.sizes).map(([id, c]) => `| \`--ns-size-${id}\` | ${cell(c.label)} |`),
    ...Object.entries(t.fonts).map(([id, c]) => `| \`--ns-font-${id}\` | ${cell(c.label)} |`),
    ...Object.entries(t.textStyles).map(
      ([id, c]) => `| \`--ns-text-${id}-*\` | ${cell(c.label)} (text style) |`,
    ),
  ];
  if (!rows.length) return '';
  return `
## Design tokens

CSS variables declared in \`:root\` at the top of each stylesheet of \`src/styles/\` (redefined in the media queries for
responsive values). Changing a variable changes every element that references it.

| Variable | Name |
|---|---|
${rows.join('\n')}
`;
}
