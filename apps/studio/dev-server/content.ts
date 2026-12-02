// Entries of the content collections (08-content-collections.md, ADR-0032): `content.sqlite` in the
// project folder, through Node's built-in `node:sqlite`. One table per collection, one column per
// field, named after validated ids (never after labels); SQL through prepared statements only.
import { DatabaseSync } from 'node:sqlite';
import {
  type Collection,
  ENTRIES_MAX,
  type Entry,
  type EntryInput,
  type EntryValue,
  type Field,
  type FieldType,
  type Message,
  msg,
} from '@ns/core';

export class ContentError extends Error {
  readonly status: number;
  readonly detail: Message;
  constructor(status: number, detail: Message) {
    super(detail.key);
    this.status = status;
    this.detail = detail;
  }
}

/** Ids are validated by the schemas (letters, digits, hyphens): quoting is enough. */
const q = (id: string) => `"${id}"`;
const table = (collectionId: string) => q(`c_${collectionId}`);
const SQL_TYPE: Record<FieldType, string> = {
  text: 'TEXT',
  longText: 'TEXT',
  richText: 'TEXT',
  number: 'REAL',
  boolean: 'INTEGER',
  date: 'TEXT',
  dateTime: 'TEXT',
  image: 'TEXT',
  file: 'TEXT',
  link: 'TEXT',
  select: 'TEXT',
  reference: 'TEXT',
};
const JSON_TYPES = new Set<FieldType>(['richText', 'link']);
const target = (f: Field) => (f.type === 'reference' ? f.collection : null);
const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);

const encode = (f: Field, v: EntryValue | null) =>
  v === null ? null : JSON_TYPES.has(f.type) ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v;
const decode = (f: Field, v: unknown): EntryValue | null =>
  v === null || v === undefined
    ? null
    : JSON_TYPES.has(f.type)
      ? (JSON.parse(v as string) as EntryValue)
      : f.type === 'boolean'
        ? v === 1
        : (v as EntryValue);

type Row = Record<string, unknown>;
/** An entry as carried by a project archive (SB-12): no previous version. */
export type StoredEntry = Omit<Entry, 'hasPrevious'>;

export function openContent(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS ns_fields (
      collection TEXT NOT NULL, field TEXT NOT NULL, type TEXT NOT NULL, target TEXT,
      PRIMARY KEY (collection, field));
    CREATE TABLE IF NOT EXISTS ns_collections (id TEXT PRIMARY KEY);`);

  const transaction = <T>(run: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  const toEntry = (c: Collection, row: Row): Entry => ({
    id: row._id as string,
    slug: row._slug as string,
    status: row._status as Entry['status'],
    createdAt: row._created as string,
    updatedAt: row._updated as string,
    values: Object.fromEntries(c.fields.map((f) => [f.id, decode(f, row[f.id])])),
    hasPrevious: row._previous !== null,
  });
  const row = (c: Collection, id: string) =>
    db.prepare(`SELECT * FROM ${table(c.id)} WHERE _id = ?`).get(id) as Row | undefined;
  const found = (c: Collection, id: string) => {
    const r = row(c, id);
    if (!r) throw new ContentError(404, msg('server.entry'));
    return r;
  };

  /** Entries of other collections (current fields only) that refer to entry `id` of `c`. */
  const referrers = (all: Collection[], c: Collection, id: string) => {
    let count = 0;
    for (const other of all)
      for (const f of other.fields)
        if (f.type === 'reference' && f.collection === c.id)
          count += (
            db.prepare(`SELECT count(*) AS n FROM ${table(other.id)} WHERE ${q(f.id)} = ?`).get(id) as {
              n: number;
            }
          ).n;
    return count;
  };
  const checkReferences = (all: Collection[], c: Collection, input: EntryInput) => {
    for (const f of c.fields) {
      const value = input.values[f.id];
      if (f.type !== 'reference' || value == null) continue;
      const to = all.find((o) => o.id === f.collection);
      if (!to || !row(to, value as string))
        throw new ContentError(422, msg('server.referenceMissing', { field: f.id }));
    }
  };
  const write = (c: Collection, id: string, input: EntryInput, extra: Record<string, string | null>) => {
    const cols = { _slug: input.slug, _status: input.status, ...extra };
    const fieldCols = Object.fromEntries(c.fields.map((f) => [f.id, encode(f, input.values[f.id] ?? null)]));
    const all = { ...cols, ...fieldCols };
    const names = Object.keys(all);
    try {
      if (row(c, id))
        db.prepare(
          `UPDATE ${table(c.id)} SET ${names.map((n) => `${q(n)} = ?`).join(', ')} WHERE _id = ?`,
        ).run(...(Object.values(all) as never[]), id);
      else
        db.prepare(
          `INSERT INTO ${table(c.id)} (_id, ${names.map(q).join(', ')}) VALUES (?, ${names.map(() => '?').join(', ')})`,
        ).run(id, ...(Object.values(all) as never[]));
    } catch (e) {
      if (String((e as Error).message).includes('UNIQUE'))
        throw new ContentError(409, msg('server.slugTaken'));
      throw e;
    }
  };

  return {
    /**
     * Brings the tables to the definitions, in one transaction. A field whose type (or referenced
     * collection) changed is refused (ADR-0032). Removed collections and fields are renamed out of
     * the way, not erased: their data stays recoverable by hand (as deleted projects, ADR-0008).
     */
    sync(collections: Collection[]) {
      transaction(() => {
        const known = new Map<string, { type: string; target: string | null }>();
        for (const r of db.prepare('SELECT * FROM ns_fields').all() as Row[])
          known.set(`${r.collection}/${r.field}`, {
            type: r.type as string,
            target: r.target as string | null,
          });
        for (const c of collections)
          for (const f of c.fields) {
            const k = known.get(`${c.id}/${f.id}`);
            if (k && (k.type !== f.type || k.target !== target(f)))
              throw new ContentError(409, msg('server.fieldType', { collection: c.id, field: f.id }));
          }
        const ids = new Set(collections.map((c) => c.id));
        const now = stamp();
        for (const { id } of db.prepare('SELECT id FROM ns_collections').all() as { id: string }[]) {
          if (ids.has(id)) continue;
          db.exec(`ALTER TABLE ${table(id)} RENAME TO ${q(`_removed_c_${id}_${now}`)}`);
          db.prepare('DELETE FROM ns_collections WHERE id = ?').run(id);
          db.prepare('DELETE FROM ns_fields WHERE collection = ?').run(id);
        }
        for (const c of collections) {
          db.exec(`CREATE TABLE IF NOT EXISTS ${table(c.id)} (
            _id TEXT PRIMARY KEY, _slug TEXT NOT NULL UNIQUE, _status TEXT NOT NULL,
            _created TEXT NOT NULL, _updated TEXT NOT NULL, _previous TEXT)`);
          db.prepare('INSERT OR IGNORE INTO ns_collections (id) VALUES (?)').run(c.id);
          const fields = new Set(c.fields.map((f) => f.id));
          for (const r of db.prepare('SELECT field FROM ns_fields WHERE collection = ?').all(c.id) as Row[]) {
            const field = r.field as string;
            if (fields.has(field)) continue;
            db.exec(
              `ALTER TABLE ${table(c.id)} RENAME COLUMN ${q(field)} TO ${q(`_removed_${field}_${now}`)}`,
            );
            db.prepare('DELETE FROM ns_fields WHERE collection = ? AND field = ?').run(c.id, field);
          }
          for (const f of c.fields) {
            if (known.has(`${c.id}/${f.id}`)) continue;
            db.exec(`ALTER TABLE ${table(c.id)} ADD COLUMN ${q(f.id)} ${SQL_TYPE[f.type]}`);
            db.prepare('INSERT INTO ns_fields (collection, field, type, target) VALUES (?, ?, ?, ?)').run(
              c.id,
              f.id,
              f.type,
              target(f),
            );
          }
        }
      });
    },

    list: (c: Collection) =>
      (db.prepare(`SELECT * FROM ${table(c.id)} ORDER BY _created, _id`).all() as Row[]).map((r) =>
        toEntry(c, r),
      ),
    get: (c: Collection, id: string) => toEntry(c, found(c, id)),

    create(all: Collection[], c: Collection, input: EntryInput, id: string) {
      return transaction(() => {
        const { n } = db.prepare(`SELECT count(*) AS n FROM ${table(c.id)}`).get() as { n: number };
        if (n >= ENTRIES_MAX) throw new ContentError(409, msg('server.entriesLimit', { max: ENTRIES_MAX }));
        checkReferences(all, c, input);
        const now = new Date().toISOString();
        write(c, id, input, { _created: now, _updated: now, _previous: null });
        return toEntry(c, found(c, id));
      });
    },

    /** Saves an entry; its version before the change becomes the previous one (CO-02). */
    update(all: Collection[], c: Collection, id: string, input: EntryInput) {
      return transaction(() => {
        const before = toEntry(c, found(c, id));
        checkReferences(all, c, input);
        const previous = JSON.stringify({ slug: before.slug, status: before.status, values: before.values });
        write(c, id, input, { _updated: new Date().toISOString(), _previous: previous });
        return toEntry(c, found(c, id));
      });
    },

    /** Swaps the entry with its previous version: restoring twice gives back the change. */
    restore(all: Collection[], c: Collection, id: string) {
      return transaction(() => {
        const r = found(c, id);
        if (r._previous === null) throw new ContentError(409, msg('server.noPrevious'));
        const saved = JSON.parse(r._previous as string) as EntryInput;
        // Values of fields added since then are kept; those removed are dropped.
        const current = toEntry(c, r);
        const input: EntryInput = {
          slug: saved.slug,
          status: saved.status,
          values: Object.fromEntries(
            c.fields.map((f) => [
              f.id,
              f.id in saved.values ? (saved.values[f.id] ?? null) : (current.values[f.id] ?? null),
            ]),
          ),
        };
        checkReferences(all, c, input);
        const previous = JSON.stringify({
          slug: current.slug,
          status: current.status,
          values: current.values,
        });
        write(c, id, input, { _updated: new Date().toISOString(), _previous: previous });
        return toEntry(c, found(c, id));
      });
    },

    /** Deletes an entry, unless other entries refer to it. */
    remove(all: Collection[], c: Collection, id: string) {
      transaction(() => {
        found(c, id);
        const count = referrers(all, c, id);
        if (count) throw new ContentError(409, msg('server.entryUsed', { count }));
        db.prepare(`DELETE FROM ${table(c.id)} WHERE _id = ?`).run(id);
      });
    },

    /** Every entry, for a project archive. */
    dump(collections: Collection[]): Record<string, StoredEntry[]> {
      return Object.fromEntries(
        collections.map((c) => [c.id, this.list(c).map(({ hasPrevious: _, ...e }) => e)]),
      );
    },

    /** Entries of an archive, already checked; references are left as they are (reported by the checks). */
    insert(c: Collection, id: string, input: EntryInput, createdAt: string, updatedAt: string) {
      write(c, id, input, { _created: createdAt, _updated: updatedAt, _previous: null });
    },

    /**
     * A copy of the database for the export (CO-09, `data/content.sqlite`): the ready entries only,
     * without their previous versions. `path` must not exist.
     */
    exportReady(collections: Collection[], path: string) {
      db.prepare('VACUUM INTO ?').run(path);
      // Drafts may be referred to by ready entries: their references are kept as they are.
      const copy = new DatabaseSync(path, { enableForeignKeyConstraints: false });
      try {
        for (const c of collections)
          copy.exec(
            `DELETE FROM ${table(c.id)} WHERE _status <> 'ready'; UPDATE ${table(c.id)} SET _previous = NULL;`,
          );
        copy.exec('PRAGMA journal_mode = DELETE; VACUUM;');
      } finally {
        copy.close();
      }
    },

    close: () => db.close(),
  };
}

export type ContentStore = ReturnType<typeof openContent>;
