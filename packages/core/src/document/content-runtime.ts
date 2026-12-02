// Content runtime (CO-09, ADR-0032): how entries become what the views show. The Studio uses it for
// the canvas, and the export copies this file verbatim to `src/lib/content.ts`, where the pages run it
// at build time: one implementation for both (fidelity). Standalone on purpose: no import.

/** A field of a collection, as far as rendering goes. */
export type ContentField = {
  id: string;
  type: string;
  decimals?: number | undefined;
  options?: readonly { value: string; label: string }[] | undefined;
};
export type ContentCollection = { id: string; fields: readonly ContentField[] };
export type ContentEntry = {
  id: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  values: Readonly<Record<string, unknown>>;
};
/** The entry a node is rendered with (a list's repetition, or a detail page's entry). */
export type CurrentEntry = { id: string; values: Readonly<Record<string, unknown>> };

export type ContentLink =
  | { kind: 'url'; href: string }
  | { kind: 'page'; pageId: string }
  | { kind: 'asset'; assetId: string }
  | { kind: 'entry'; collection: string; entryId: string };
/** A run of rich text (ADR-0020): its text, marks and link. */
export type ContentRun = { text: string; link?: ContentLink | undefined; [mark: string]: unknown };

/** What a collection list shows (CO-04): its source, filter, sort and limit (the page size). */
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

/** A field's value as text, in the site language (numbers, dates, the label of a choice). */
export function fieldText(field: ContentField, value: unknown, lang: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  switch (field.type) {
    case 'number':
      return new Intl.NumberFormat(lang, { maximumFractionDigits: field.decimals ?? 2 }).format(
        value as number,
      );
    case 'date':
      return new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(
        new Date(`${value as string}T00:00:00Z`),
      );
    case 'dateTime':
      return new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(
        new Date(`${value as string}:00Z`),
      );
    case 'select':
      return field.options?.find((o) => o.value === value)?.label ?? null;
    default:
      return typeof value === 'string' ? value : null;
  }
}

/** Paragraphs of a field's value, for a rich text property; plain text splits on blank lines. */
export function fieldParagraphs(field: ContentField, value: unknown, lang: string): ContentRun[][] | null {
  if (field.type === 'richText')
    return Array.isArray(value) && value.length ? (value as ContentRun[][]) : null;
  const text = fieldText(field, value, lang);
  if (!text) return null;
  return text
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => [{ text: p }]);
}

const empty = (v: unknown) => v === null || v === undefined || v === '';
/** Empty values last; numbers by value; the rest as text. */
const compare = (a: unknown, b: unknown) =>
  a === b
    ? 0
    : empty(a)
      ? 1
      : empty(b)
        ? -1
        : typeof a === 'number' && typeof b === 'number'
          ? a - b
          : String(a).localeCompare(String(b));

/**
 * The entries a list matches, in order, before its limit. An unknown filter or sort field is ignored,
 * as is a filter on the current entry without one; the current entry is never listed with it.
 */
export function matchEntries(
  collection: ContentCollection,
  entries: readonly ContentEntry[],
  q: ListQuery,
  current?: CurrentEntry,
): ContentEntry[] {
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
  const key = (e: ContentEntry) =>
    sort ? e.values[sort.id] : q.sortBy === 'createdAt' ? e.createdAt : e.updatedAt;
  return kept.sort(
    (a, b) => (q.sortDir === 'asc' ? 1 : -1) * compare(key(a), key(b)) || compare(a.slug, b.slug),
  );
}

/** The entries one page of a list shows (`page` from 1); `limit` is the page size. */
export function selectEntries(
  collection: ContentCollection,
  entries: readonly ContentEntry[],
  q: ListQuery,
  current?: CurrentEntry,
  page = 1,
): ContentEntry[] {
  return matchEntries(collection, entries, q, current).slice((page - 1) * q.limit, page * q.limit);
}

/** Number of pages of a paginated list: at least one. */
export const pageCount = (matching: number, limit: number) => Math.max(1, Math.ceil(matching / limit));

/** Address of page `n` of a page at `path` (`/catalog/` → `/catalog/page/2/`). */
export const pagedPath = (path: string, n: number) => (n > 1 ? `${path}page/${n}/` : path);

/** Navigation of a paginated list: the page shown and the address of every page. */
export type Pagination = { current: number; pages: string[] };
export const pagination = (path: string, current: number, count: number): Pagination => ({
  current,
  pages: Array.from({ length: count }, (_, i) => pagedPath(path, i + 1)),
});

// ---------- From an entry's values to the props of a view ----------

/** What a rendered page knows to turn values into view props. */
export type RenderData = {
  lang: string;
  /** Prefix of page links (the Studio's site preview); none in exports. */
  base: string;
  mediaBase: string;
  /** Public path of every page, by id. */
  pages: Readonly<Record<string, string>>;
  /** The media of the library: file, intrinsic size, default alternative text. */
  assets: Readonly<
    Record<
      string,
      {
        kind: string;
        file: string;
        width?: number | undefined;
        height?: number | undefined;
        alt?: string | undefined;
      }
    >
  >;
  /** Path of each collection's detail page, by collection id. */
  details: Readonly<Record<string, string>>;
  /** Entries by collection, for the addresses of entry links. */
  entries: Readonly<Record<string, readonly { id: string; slug: string }[]>>;
  /** Responsive variants of the raster images (exports only), by media id. */
  media?: Readonly<Record<string, Record<string, unknown>>> | undefined;
};

/** Address of an entry's page, under its collection's detail page; none without one. */
export function entryHref(data: RenderData, collection: string, entryId: string): string | null {
  const detail = data.details[collection];
  const entry = data.entries[collection]?.find((e) => e.id === entryId);
  return detail !== undefined && entry ? `${data.base}${detail}${entry.slug}/` : null;
}

/** href of a link; a missing target falls back to `#` (reported by the checks). */
export function linkHref(link: ContentLink, data: RenderData): string {
  switch (link.kind) {
    case 'url':
      return link.href;
    case 'asset': {
      const asset = data.assets[link.assetId];
      return asset ? `${data.mediaBase}${asset.file}` : '#';
    }
    case 'entry':
      return entryHref(data, link.collection, link.entryId) ?? '#';
    default: {
      const path = data.pages[link.pageId];
      return path !== undefined ? `${data.base}${path}` : '#';
    }
  }
}

export const resolveRuns = (runs: readonly ContentRun[], data: RenderData) =>
  runs.map(({ link, ...run }) => (link ? { ...run, href: linkHref(link, data) } : run));

/**
 * How a bound property reaches the view: `text` under the same name, `runs` (a heading), `paragraphs`
 * (a text), `image` (a picture: address, size, alternative), `alt` (the alternative of a picture,
 * unless decorative), `href` (a link).
 */
export type BindingKind = 'text' | 'runs' | 'paragraphs' | 'image' | 'alt' | 'href';
/** One bound property of a node: its kind, the property, the field; a decorative picture has no alternative. */
export type Binding = [kind: BindingKind, prop: string, field: string, decorative?: boolean];

/**
 * View props of a node rendered with an entry: its own view props (the placeholders), then each bound
 * property with the field's value; an empty value keeps the placeholder.
 */
export function bindView(
  props: Readonly<Record<string, unknown>>,
  bindings: readonly Binding[],
  collection: ContentCollection,
  entry: CurrentEntry,
  data: RenderData,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...props };
  for (const [kind, prop, fieldId, decorative] of bindings) {
    const field = collection.fields.find((f) => f.id === fieldId);
    if (!field) continue;
    const value = entry.values[field.id];
    if (kind === 'runs' || kind === 'paragraphs') {
      const paragraphs = fieldParagraphs(field, value, data.lang);
      if (!paragraphs) continue;
      if (kind === 'paragraphs') out.paragraphs = paragraphs.map((runs) => resolveRuns(runs, data));
      // One paragraph only (a heading): its runs; several are joined by a line break.
      else
        out.runs = resolveRuns(
          paragraphs.flatMap((runs, i) => (i ? [{ text: '\n' }, ...runs] : runs)),
          data,
        );
    } else if (kind === 'image') {
      const asset = typeof value === 'string' ? data.assets[value] : undefined;
      if (!asset || (asset.kind !== 'image' && asset.kind !== 'svg')) continue;
      out.src = `${data.mediaBase}${asset.file}`;
      out.width = asset.width ?? null;
      out.height = asset.height ?? null;
      // The library's alternative text describes the bound picture, not the placeholder.
      if (asset.alt && !decorative) out.alt = asset.alt;
      delete out.srcSet;
      delete out.sizes;
      Object.assign(out, data.media?.[value as string]);
    } else if (kind === 'href') {
      if (value && typeof value === 'object') out.href = linkHref(value as ContentLink, data);
    } else {
      const text = fieldText(field, value, data.lang);
      if (!text) continue;
      if (kind === 'alt') {
        if (!decorative) out.alt = text;
      } else out[prop] = text;
    }
  }
  return out;
}

/** Fields giving the search title, description and sharing image of an entry's page (CO-05). */
export type SeoFields = {
  title?: string | undefined;
  description?: string | undefined;
  image?: string | undefined;
};

/** Search title, description and sharing image (a media id) of an entry's page, from its fields. */
export function entrySeo(
  collection: ContentCollection,
  entry: CurrentEntry,
  fields: SeoFields,
  lang: string,
) {
  const text = (id: string | undefined) => {
    const field = collection.fields.find((f) => f.id === id);
    return (field && fieldText(field, entry.values[field.id], lang)) || undefined;
  };
  const image = fields.image ? entry.values[fields.image] : undefined;
  return {
    title: text(fields.title)?.slice(0, 120),
    description: text(fields.description)?.slice(0, 320),
    image: typeof image === 'string' ? image : undefined,
  };
}
