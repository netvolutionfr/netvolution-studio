// Bindings (CO-03, ADR-0032): a content property of a node takes its value from a field of the
// current entry, inside a collection list. The value in `props` stays the placeholder, shown when the
// field is empty or outside any entry.
import { z } from 'zod';
import type { ComponentDefinition, PropField } from '../registry/registry.ts';
import {
  type Collection,
  checkEntry,
  collectionById,
  type Entry,
  type EntryInput,
  entryIdSchema,
  type Field,
} from './collections.ts';
import {
  type Binding,
  type BindingKind,
  entrySeo,
  fieldText,
  type ListQuery,
  type RenderData,
  selectEntries as runtimeSelect,
} from './content-runtime.ts';
import { MEDIA_PATH, pagePath } from './links.ts';

export { fieldText };

import type { Detail, DocNode, Page, Site } from './schema.ts';

/** The entry a node is rendered with: one repetition of a collection list, or a detail page's entry. */
export type EntryScope = { collection: Collection; id: string; values: Entry['values'] };

const TEXTUAL = new Set<Field['type']>(['text', 'longText', 'number', 'date', 'dateTime', 'select']);

/** Whether a collection field can feed a content property of a component. */
export function canBind(prop: PropField, field: Field): boolean {
  switch (prop.kind) {
    case 'text':
    case 'textarea':
      return prop.bindable !== false && TEXTUAL.has(field.type);
    case 'richText':
      return TEXTUAL.has(field.type) || field.type === 'richText';
    case 'asset':
      return field.type === 'image' && prop.accept.some((a) => a === 'image' || a === 'svg');
    case 'link':
      return field.type === 'link';
    default:
      return false;
  }
}

/** How a bound property of a component reaches its view (content runtime); null: not bindable. */
export function bindingKind(def: ComponentDefinition, prop: string): BindingKind | null {
  const f = def.fields.find((x) => x.prop === prop);
  switch (f?.kind) {
    case 'richText':
      return f.paragraphs ? 'paragraphs' : 'runs';
    case 'asset':
      return f.accept.some((a) => a === 'image' || a === 'svg') ? 'image' : null;
    case 'link':
      return 'href';
    case 'text':
    case 'textarea':
      if (f.bindable === false) return null;
      // The alternative of a picture is left empty when the picture is decorative.
      return def.type === 'image' && prop === 'alt' ? 'alt' : 'text';
    default:
      return null;
  }
}

/** The bound properties of a node, in their order, for `bindView`; incompatible fields left out. */
export function nodeBindings(def: ComponentDefinition, node: DocNode, collection: Collection): Binding[] {
  return Object.entries(node.bindings ?? {}).flatMap(([prop, { field }]): Binding[] => {
    const kind = bindingKind(def, prop);
    const control = def.fields.find((f) => f.prop === prop);
    const target = collection.fields.find((f) => f.id === field);
    if (!kind || !control || !target || !canBind(control, target)) return [];
    return [[kind, prop, field, ...(node.props.decorative === true ? [true] : [])] as Binding];
  });
}

/** What the content runtime needs of a render (links, media, entries); cached per render context. */
const renderData = new WeakMap<object, RenderData>();
export function contentData(ctx: {
  site: Site;
  basePath?: string | undefined;
  mediaBase?: string | undefined;
  entries?: Readonly<Record<string, readonly Entry[]>> | undefined;
}): RenderData {
  const cached = renderData.get(ctx);
  if (cached) return cached;
  const { site } = ctx;
  const data: RenderData = {
    lang: site.settings.lang,
    base: ctx.basePath ?? '',
    mediaBase: ctx.mediaBase ?? MEDIA_PATH,
    pages: Object.fromEntries(site.pages.map((p) => [p.id, pagePath(p.slug)])),
    assets: site.assets,
    details: Object.fromEntries(
      site.pages.flatMap((p) => (p.detail ? [[p.detail.collection, pagePath(p.slug)]] : [])),
    ),
    entries: ctx.entries ?? {},
  };
  renderData.set(ctx, data);
  return data;
}

/** What a collection list shows (CO-04): its source, filter, sort and page size. */
export type { ListQuery } from './content-runtime.ts';
/** Sort keys that are not fields. */
export const SYSTEM_SORTS = ['updatedAt', 'createdAt'] as const;

/** The entries a list shows (its first page); an unknown filter or sort field is ignored. */
export function selectEntries(
  collection: Collection,
  entries: readonly Entry[],
  q: ListQuery,
  current?: EntryScope,
): Entry[] {
  return runtimeSelect(collection, entries, q, current) as Entry[];
}

const entryShape = z.strictObject({
  id: entryIdSchema,
  slug: z.string(),
  status: z.enum(['draft', 'ready']),
  values: z.record(z.string(), z.unknown()),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  hasPrevious: z.boolean(),
});

/** Entries received from outside (the canvas's trust boundary): each one checked like on input. */
export function validEntries(site: Site, raw: unknown): Record<string, Entry[]> {
  const out: Record<string, Entry[]> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const collection of site.collections ?? []) {
    const list = (raw as Record<string, unknown>)[collection.id];
    if (!Array.isArray(list)) continue;
    out[collection.id] = list.flatMap((item) => {
      const entry = entryShape.safeParse(item);
      if (!entry.success) return [];
      const checked = checkEntry(site, collection, entry.data as EntryInput);
      return checked.ok ? [{ ...entry.data, ...checked.entry } as Entry] : [];
    });
  }
  return out;
}

/**
 * Children a collection list renders (canvas and export alike): its item template once per entry
 * selected, each with its entry; without any, the empty state, or the template with its placeholders.
 */
export function listItems(
  site: Site,
  node: DocNode,
  entries: Readonly<Record<string, readonly Entry[]>> | undefined,
  /** The entry of the detail page the list is on, for the filters on the current entry. */
  current?: EntryScope,
): { key: string; id: string; scope?: EntryScope }[] {
  const plain = node.children.map((id) => ({ key: id, id }));
  const q = node.props as unknown as ListQuery;
  const collection = q.collection ? collectionById(site, q.collection) : undefined;
  const [template, empty] = node.children;
  if (!collection || !template) return plain;
  const selected = selectEntries(collection, entries?.[collection.id] ?? [], q, current);
  if (!selected.length) return [{ key: (empty ?? template) as string, id: (empty ?? template) as string }];
  return selected.map((e) => ({
    key: `${e.id}-${template}`,
    id: template,
    scope: { collection, id: e.id, values: e.values },
  }));
}

/** Fields giving the title, description and sharing image of a detail page: chosen, else the defaults. */
export function detailSeoFields(collection: Collection, detail: Detail) {
  const field = (id: string | undefined) => collection.fields.find((f) => f.id === id);
  const texts = collection.fields.filter((f) => f.type === 'text');
  const title = field(detail.title) ?? texts[0];
  const description =
    field(detail.description) ??
    collection.fields.find((f) => f !== title && (f.type === 'text' || f.type === 'longText'));
  const image = field(detail.image) ?? collection.fields.find((f) => f.type === 'image');
  return { title, description, image };
}

/** A page as rendered: a page of the site, or the detail page of one entry (CO-05). */
export type RenderedPage = { page: Page; entry?: EntryScope };

/**
 * Pages rendered for the published site: the published pages, except detail pages, which give one
 * page per ready entry instead, at `<slug>/<entry slug>`, with the SEO metadata of its fields.
 */
export function renderedPages(
  site: Site,
  entries: Readonly<Record<string, readonly Entry[]>> | undefined,
): RenderedPage[] {
  return site.pages
    .filter((p) => p.publish)
    .flatMap((page): RenderedPage[] => {
      if (!page.detail) return [{ page }];
      const collection = collectionById(site, page.detail.collection);
      if (!collection) return [];
      const fields = detailSeoFields(collection, page.detail);
      const ids = { title: fields.title?.id, description: fields.description?.id, image: fields.image?.id };
      return (entries?.[collection.id] ?? []).map((e) => {
        const seo = entrySeo(collection, e, ids, site.settings.lang);
        const image = seo.image && site.assets[seo.image] ? seo.image : page.seo?.image;
        return {
          page: {
            ...page,
            slug: page.slug ? `${page.slug}/${e.slug}` : e.slug,
            title: seo.title ?? e.slug,
            seo: { ...page.seo, title: seo.title, description: seo.description, image },
          },
          entry: { collection, id: e.id, values: e.values },
        };
      });
    });
}

/** Paths of the pages generated for entries that collide with a page of the site (or each other). */
export function entryPathConflicts(site: Site, entries: Readonly<Record<string, readonly Entry[]>>) {
  const taken = new Set(site.pages.filter((p) => !p.detail).map((p) => pagePath(p.slug)));
  return renderedPages(site, entries)
    .filter((r) => r.entry)
    .map((r) => pagePath(r.page.slug))
    .filter((path) => taken.has(path));
}

/** Entry shown by a detail page in the canvas (CO-06): the chosen one if ready, else the first. */
export function detailEntry(
  site: Site,
  pageId: string,
  entries: Readonly<Record<string, readonly Entry[]>> | undefined,
  chosen?: string,
): EntryScope | undefined {
  const detail = site.pages.find((p) => p.id === pageId)?.detail;
  const collection = detail && collectionById(site, detail.collection);
  const list = collection ? (entries?.[collection.id] ?? []) : [];
  const entry = list.find((e) => e.id === chosen) ?? list[0];
  return collection && entry ? { collection, id: entry.id, values: entry.values } : undefined;
}
