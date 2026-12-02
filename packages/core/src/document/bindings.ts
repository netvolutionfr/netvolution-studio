// Bindings (CO-03, ADR-0032): a content property of a node takes its value from a field of the
// current entry, inside a collection list. The value in `props` stays the placeholder, shown when the
// field is empty or outside any entry.
import { z } from 'zod';
import type { PropField } from '../registry/registry.ts';
import {
  type Collection,
  checkEntry,
  collectionById,
  type Entry,
  type EntryInput,
  entryIdSchema,
  type Field,
} from './collections.ts';
import { pagePath } from './links.ts';
import type { Inline } from './rich.ts';
import type { Detail, DocNode, Page, Site } from './schema.ts';

/** The entry a node is rendered with: one repetition of a collection list, or a detail page's entry. */
export type EntryScope = { collection: Collection; id: string; values: Entry['values'] };

const TEXTUAL = new Set<Field['type']>(['text', 'longText', 'number', 'date', 'dateTime', 'select']);

/** Whether a collection field can feed a content property of a component. */
export function canBind(prop: PropField, field: Field): boolean {
  switch (prop.kind) {
    case 'text':
    case 'textarea':
      return TEXTUAL.has(field.type);
    case 'richText':
      return TEXTUAL.has(field.type) || field.type === 'richText';
    case 'asset':
      return field.type === 'image'
        ? prop.accept.some((a) => a === 'image' || a === 'svg')
        : field.type === 'file' && prop.accept.includes('file');
    case 'link':
      return field.type === 'link';
    default:
      return false;
  }
}

/** A field's value as text, in the site language (numbers, dates, the label of a choice). */
export function fieldText(field: Field, value: unknown, lang: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  switch (field.type) {
    case 'number': {
      const digits = field.decimals ?? 2;
      return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(value as number);
    }
    case 'date':
      return new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(
        new Date(`${value as string}T00:00:00Z`),
      );
    case 'dateTime':
      return new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(
        new Date(`${value as string}:00Z`),
      );
    case 'select':
      return field.options.find((o) => o.value === value)?.label ?? null;
    default:
      return typeof value === 'string' ? value : null;
  }
}

/** Paragraphs of a field's value, for a rich text property. */
function paragraphsOf(field: Field, value: unknown, lang: string): Inline[][] | null {
  if (field.type === 'richText') return Array.isArray(value) && value.length ? (value as Inline[][]) : null;
  const text = fieldText(field, value, lang);
  if (!text) return null;
  return text
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => [{ text: p }]);
}

/**
 * Props of a node rendered with an entry: each bound property takes the field's value, converted to the
 * property's shape; an empty field, an unknown field or an incompatible one keeps the placeholder.
 */
export function bindProps(
  site: Site,
  node: DocNode,
  fields: readonly PropField[],
  scope: EntryScope,
): Record<string, unknown> {
  if (!node.bindings) return node.props;
  // Values of the entry, already checked against their fields: not the document's JSON props.
  const props: Record<string, unknown> = { ...node.props };
  const lang = site.settings.lang;
  for (const [prop, binding] of Object.entries(node.bindings)) {
    const field = scope.collection.fields.find((f) => f.id === binding.field);
    const control = fields.find((f) => f.prop === prop);
    if (!field || !control || !canBind(control, field)) continue;
    const value = scope.values[field.id];
    if (control.kind === 'richText') {
      const paragraphs = paragraphsOf(field, value, lang);
      if (!paragraphs) continue;
      // One paragraph only (a heading): its runs; several are joined by a line break.
      props[prop] = control.paragraphs
        ? paragraphs
        : paragraphs.flatMap((runs, i) => (i ? [{ text: '\n' }, ...runs] : runs));
    } else if (control.kind === 'asset') {
      if (typeof value !== 'string' || !site.assets[value]) continue;
      props[prop] = value;
      // The library's alternative text describes the bound picture, not the placeholder.
      const asset = site.assets[value];
      if ('alt' in props && asset && 'alt' in asset && asset.alt) props.alt = asset.alt;
    } else if (control.kind === 'link') {
      if (value) props[prop] = value;
    } else {
      const text = fieldText(field, value, lang);
      if (text) props[prop] = text;
    }
  }
  return props;
}

/** What a collection list shows (CO-04): its source, filter, sort and limit. */
export type ListQuery = {
  collection: string | null;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  limit: number;
  filterField: string;
  /** `sameAs`: same value as the current entry's field; `refersTo`: the field references the current entry. */
  filterOp: 'equals' | 'contains' | 'before' | 'after' | 'sameAs' | 'refersTo';
  filterValue: string;
};
/** Sort keys that are not fields. */
export const SYSTEM_SORTS = ['updatedAt', 'createdAt'] as const;

const compare = (a: unknown, b: unknown) =>
  a === b
    ? 0
    : a === null || a === undefined || a === ''
      ? 1
      : b === null || b === undefined || b === ''
        ? -1
        : typeof a === 'number' && typeof b === 'number'
          ? a - b
          : String(a).localeCompare(String(b));

/**
 * The entries a list shows, in order; an unknown filter or sort field is ignored, as is a filter on the
 * current entry without one (outside a detail page). The current entry is never listed with it.
 */
export function selectEntries(
  collection: Collection,
  entries: readonly Entry[],
  q: ListQuery,
  current?: EntryScope,
): Entry[] {
  const relative = q.filterOp === 'sameAs' || q.filterOp === 'refersTo';
  const filter = relative && !current ? undefined : collection.fields.find((f) => f.id === q.filterField);
  const wanted = q.filterValue.trim().toLowerCase();
  const kept = filter
    ? entries.filter((e) => {
        const v = e.values[filter.id];
        if (v === null || v === undefined) return false;
        if (q.filterOp === 'refersTo') return v === current?.id;
        if (q.filterOp === 'sameAs') return e.id !== current?.id && v === current?.values[filter.id];
        if (q.filterOp === 'contains')
          return (fieldText(filter, v, 'en') ?? '').toLowerCase().includes(wanted);
        if (q.filterOp === 'equals') return String(v).toLowerCase() === wanted;
        const order = compare(
          typeof v === 'number' ? v : String(v),
          filter.type === 'number' ? Number(wanted) : wanted,
        );
        return q.filterOp === 'before' ? order < 0 : order > 0;
      })
    : [...entries];
  const sort = collection.fields.find((f) => f.id === q.sortBy);
  const key = (e: Entry) => (sort ? e.values[sort.id] : q.sortBy === 'createdAt' ? e.createdAt : e.updatedAt);
  kept.sort((a, b) => (q.sortDir === 'asc' ? 1 : -1) * compare(key(a), key(b)) || compare(a.slug, b.slug));
  return kept.slice(0, q.limit);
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
      const seo = detailSeoFields(collection, page.detail);
      const lang = site.settings.lang;
      return (entries?.[collection.id] ?? []).map((e) => {
        const text = (f: Field | undefined) => (f ? fieldText(f, e.values[f.id], lang) : null) ?? undefined;
        const image = seo.image && e.values[seo.image.id];
        return {
          page: {
            ...page,
            slug: page.slug ? `${page.slug}/${e.slug}` : e.slug,
            title: text(seo.title) ?? e.slug,
            seo: {
              ...page.seo,
              title: text(seo.title)?.slice(0, 120),
              description: text(seo.description)?.slice(0, 320),
              image: typeof image === 'string' && site.assets[image] ? image : page.seo?.image,
            },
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
