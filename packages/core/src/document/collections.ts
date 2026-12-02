// Content collections (08-content-collections.md, ADR-0032): definitions are part of the site; the
// entries live in the project's database. `checkEntry` is the single validation of an entry, used by
// the server before every write.
import { z } from 'zod';
import { type Message, type MessageKey, msg } from '../i18n/index.ts';
import { linkSchema } from './links.ts';
import { paragraphsSchema } from './rich.ts';
import type { Site } from './schema.ts';

/** Ids name tables and columns of the database: never labels typed by the user. */
export const collectionIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
export const fieldIdSchema = z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/);
export const entryIdSchema = z.string().regex(/^e[a-z0-9]{10}$/);
/** One URL segment: the entry's address under its detail page. */
export const entrySlugSchema = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'schema.slug' satisfies MessageKey);

export const TEXT_MAX = 1000;
export const LONG_TEXT_MAX = 50_000;
export const COLLECTIONS_MAX = 20;
export const FIELDS_MAX = 50;
export const ENTRIES_MAX = 2000;

const base = {
  id: fieldIdSchema,
  label: z.string().min(1).max(120),
  required: z.boolean().optional(),
  help: z.string().max(300).optional(),
};
const optionValue = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);

export const fieldSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...base,
    type: z.literal('text'),
    maxLength: z.number().int().min(1).max(TEXT_MAX).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal('longText'),
    maxLength: z.number().int().min(1).max(LONG_TEXT_MAX).optional(),
  }),
  z.strictObject({ ...base, type: z.literal('richText') }),
  z.strictObject({
    ...base,
    type: z.literal('number'),
    min: z.number().optional(),
    max: z.number().optional(),
    decimals: z.number().int().min(0).max(6).optional(),
  }),
  z.strictObject({ ...base, type: z.literal('boolean') }),
  z.strictObject({ ...base, type: z.literal('date') }),
  z.strictObject({ ...base, type: z.literal('dateTime') }),
  z.strictObject({ ...base, type: z.literal('image') }),
  z.strictObject({ ...base, type: z.literal('file') }),
  z.strictObject({ ...base, type: z.literal('link') }),
  z.strictObject({
    ...base,
    type: z.literal('select'),
    options: z
      .array(z.strictObject({ value: optionValue, label: z.string().min(1).max(120) }))
      .min(1)
      .max(100),
  }),
  /** One entry of another collection (a product's category). */
  z.strictObject({ ...base, type: z.literal('reference'), collection: collectionIdSchema }),
]);

export const collectionSchema = z.strictObject({
  id: collectionIdSchema,
  name: z.string().min(1).max(120),
  /** Name of one entry ("Product"). */
  singular: z.string().min(1).max(120),
  fields: z.array(fieldSchema).max(FIELDS_MAX),
});

export type Field = z.infer<typeof fieldSchema>;
export type FieldType = Field['type'];
export type Collection = z.infer<typeof collectionSchema>;
export type EntryStatus = 'draft' | 'ready';
export type EntryValue =
  | z.infer<typeof linkSchema>
  | z.infer<typeof paragraphsSchema>
  | string
  | number
  | boolean;
export type EntryInput = { slug: string; status: EntryStatus; values: Record<string, EntryValue | null> };
export type Entry = EntryInput & {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** A previous version can be restored (CO-02). */
  hasPrevious: boolean;
};
export type EntryError = { path: string; message: Message };

export const collectionById = (site: Site, id: string) => site.collections?.find((c) => c.id === id);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** A real calendar date: `2026-02-30` is refused. */
const realDate = (value: string) => {
  const d = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value.slice(0, 10);
};

/** Validated value of a field, or the message of its error; `null` is an empty value. */
function checkValue(site: Site, field: Field, value: unknown): { value: EntryValue | null } | Message {
  if (value === null || value === undefined || value === '') return { value: null };
  switch (field.type) {
    case 'text':
    case 'longText': {
      const max = field.maxLength ?? (field.type === 'text' ? TEXT_MAX : LONG_TEXT_MAX);
      if (typeof value !== 'string') return msg('entries.type');
      if (field.type === 'text' && value.includes('\n')) return msg('entries.oneLine');
      return value.length > max ? msg('entries.maxLength', { max }) : { value };
    }
    case 'richText':
      return paragraphsSchema.safeParse(value).success ? { value: value as EntryValue } : msg('entries.type');
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return msg('entries.type');
      if (field.min !== undefined && value < field.min) return msg('entries.min', { min: field.min });
      if (field.max !== undefined && value > field.max) return msg('entries.max', { max: field.max });
      const decimals = field.decimals ?? 2;
      return Number(value.toFixed(decimals)) === value ? { value } : msg('entries.decimals', { decimals });
    }
    case 'boolean':
      return typeof value === 'boolean' ? { value } : msg('entries.type');
    case 'date':
    case 'dateTime':
      return typeof value === 'string' &&
        (field.type === 'date' ? DATE : DATE_TIME).test(value) &&
        realDate(value)
        ? { value }
        : msg('entries.date');
    case 'image':
    case 'file': {
      const asset = typeof value === 'string' ? site.assets[value] : undefined;
      if (!asset) return msg('entries.asset');
      if (field.type === 'image' && asset.kind !== 'image' && asset.kind !== 'svg')
        return msg('entries.image');
      return { value: value as string };
    }
    case 'link': {
      const parsed = linkSchema.safeParse(value);
      if (!parsed.success) return msg('entries.link');
      const link = parsed.data;
      if (link.kind === 'page' && !site.pages.some((p) => p.id === link.pageId)) return msg('entries.link');
      if (link.kind === 'asset' && !site.assets[link.assetId]) return msg('entries.link');
      if (link.kind === 'entry' && !collectionById(site, link.collection)) return msg('entries.link');
      return { value: link };
    }
    case 'select':
      return field.options.some((o) => o.value === value)
        ? { value: value as string }
        : msg('entries.option');
    case 'reference':
      // Existence is checked by the database (foreign key).
      return entryIdSchema.safeParse(value).success ? { value: value as string } : msg('entries.reference');
  }
}

/**
 * Checks an entry against its collection. Required fields are enforced on ready entries only:
 * a draft may be incomplete.
 */
export function checkEntry(
  site: Site,
  collection: Collection,
  input: unknown,
): { ok: true; entry: EntryInput } | { ok: false; errors: EntryError[] } {
  const errors: EntryError[] = [];
  const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const slug = entrySlugSchema.safeParse(raw.slug);
  if (!slug.success) errors.push({ path: 'slug', message: msg('schema.slug') });
  const status = raw.status === 'draft' || raw.status === 'ready' ? raw.status : null;
  if (!status) errors.push({ path: 'status', message: msg('entries.status') });
  const values = (typeof raw.values === 'object' && raw.values !== null ? raw.values : {}) as Record<
    string,
    unknown
  >;
  const out: Record<string, EntryValue | null> = {};
  for (const key of Object.keys(values)) {
    if (!collection.fields.some((f) => f.id === key))
      errors.push({ path: `values.${key}`, message: msg('entries.unknownField') });
  }
  for (const field of collection.fields) {
    const checked = checkValue(site, field, values[field.id]);
    if ('key' in checked) {
      errors.push({ path: `values.${field.id}`, message: checked });
      continue;
    }
    if (checked.value === null && field.required && status === 'ready')
      errors.push({ path: `values.${field.id}`, message: msg('entries.required') });
    out[field.id] = checked.value;
  }
  return errors.length || !slug.success || !status
    ? { ok: false, errors }
    : { ok: true, entry: { slug: slug.data, status, values: out } };
}
