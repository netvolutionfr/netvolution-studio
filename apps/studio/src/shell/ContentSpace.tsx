import {
  type Collection,
  checkEntry,
  type Entry,
  type EntryInput,
  type EntryValue,
  type Field,
  isPicture,
  type Link,
  t,
  tm,
} from '@ns/core';
import { Database, History, Plus, Save, Settings2, Trash2, WandSparkles } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import type { Inline } from '../rich.ts';
import { Button } from '../ui/index.ts';
import {
  ApiError,
  deleteEntry,
  listEntries,
  mediaBase,
  restoreEntry,
  saveEntry,
  uploadMedia,
} from './api.ts';
import { CollectionDialog } from './CollectionDialog.tsx';
import { AGENT_ENTRIES, ENTRIES_CHANGED } from './entries.ts';
import { getSession, save } from './persistence.ts';
import { RichTextField } from './RichTextField.tsx';
import { useEditor, useStore } from './store.ts';

/** Address of an entry made from its title: lowercase, no accents, hyphens. */
export const slugOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);

/** Title shown for an entry: its first text field, or its address. */
export const entryTitle = (c: Collection, values: Entry['values'], slug: string) => {
  const field = c.fields.find((f) => f.type === 'text');
  const value = field ? values[field.id] : null;
  return typeof value === 'string' && value ? value : slug;
};

/**
 * Content space (CO-07): the collections of the site, their entries as a table, and a form per entry.
 * Entries are saved one by one through the API, against the saved definitions of the site.
 */
export function ContentSpace() {
  const collections = useEditor((s) => s.doc.collections) ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const [structure, setStructure] = useState<Collection | 'new' | null>(null);
  const collection = collections.find((c) => c.id === selected) ?? collections[0];

  return (
    <div className="content-space">
      <nav className="panel content-collections" aria-label={t('collections.title')}>
        <h2 className="panel-title">{t('collections.title')}</h2>
        <ul>
          {collections.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="content-collection"
                aria-current={c.id === collection?.id ? 'page' : undefined}
                onClick={() => setSelected(c.id)}
              >
                <Database aria-hidden="true" size={14} />
                {c.name}
              </button>
            </li>
          ))}
        </ul>
        <Button size="sm" icon={Plus} onClick={() => setStructure('new')}>
          {t('collections.new')}
        </Button>
      </nav>
      {collection ? (
        <Entries key={collection.id} collection={collection} onStructure={() => setStructure(collection)} />
      ) : (
        <section className="content-empty">
          <h2>{t('collections.emptyTitle')}</h2>
          <p>{t('collections.emptyText')}</p>
          <Button variant="primary" icon={Plus} onClick={() => setStructure('new')}>
            {t('collections.new')}
          </Button>
        </section>
      )}
      {structure && (
        <CollectionDialog
          initial={structure === 'new' ? null : structure}
          onClose={() => setStructure(null)}
          onDone={(id) => {
            setSelected(id);
            setStructure(null);
          }}
        />
      )}
    </div>
  );
}

type Status = 'all' | 'draft' | 'ready';

function Entries({ collection, onStructure }: { collection: Collection; onStructure: () => void }) {
  const store = useStore();
  const projectId = useEditor((s) => s.doc.id);
  const savedCollection = useEditor((s) => s.savedDoc.collections?.find((c) => c.id === collection.id));
  const unsaved = JSON.stringify(savedCollection) !== JSON.stringify(collection);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [open, setOpen] = useState<Entry | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await listEntries(projectId, collection.id));
      setError(null);
      // The canvas, kept loaded behind this space, shows the entries as they are now.
      window.dispatchEvent(new Event(ENTRIES_CHANGED));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId, collection.id]);
  useEffect(() => {
    if (unsaved) return;
    void load();
    // An agent's changes (MC-07).
    const reload = () => void load();
    window.addEventListener(AGENT_ENTRIES, reload);
    return () => window.removeEventListener(AGENT_ENTRIES, reload);
  }, [load, unsaved]);

  if (unsaved)
    return (
      <section className="content-main content-empty">
        <h2>{collection.name}</h2>
        <p>{t('collections.unsaved')}</p>
        <Button variant="primary" icon={Save} onClick={() => void save(store)}>
          {t('collections.saveProject')}
        </Button>
      </section>
    );

  const q = query.trim().toLowerCase();
  const shown = (entries ?? []).filter(
    (e) =>
      (status === 'all' || e.status === status) &&
      (!q || `${entryTitle(collection, e.values, e.slug)} ${e.slug}`.toLowerCase().includes(q)),
  );
  return (
    <>
      <section className="content-main" aria-labelledby="content-title">
        <header className="content-header">
          <h2 id="content-title">{collection.name}</h2>
        </header>
        <div className="content-filters">
          <input
            type="search"
            aria-label={t('collections.search')}
            placeholder={t('collections.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label={t('collections.statusFilter')}
            value={status}
            onChange={(e) => setStatus(e.target.value as Status)}
          >
            <option value="all">{t('collections.allStatuses')}</option>
            <option value="draft">{t('collections.draft')}</option>
            <option value="ready">{t('collections.ready')}</option>
          </select>
          <span className="hint">{t('collections.count', { count: shown.length })}</span>
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {entries && entries.length === 0 ? (
          <p className="hint">{t('collections.noEntries', { name: collection.singular })}</p>
        ) : (
          <table className="content-table">
            <thead>
              <tr>
                <th scope="col">{t('collections.entryTitle')}</th>
                <th scope="col">{t('collections.status')}</th>
                <th scope="col">{t('collections.updated')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id} aria-selected={open !== 'new' && open?.id === e.id}>
                  <td>
                    <button type="button" className="link-button" onClick={() => setOpen(e)}>
                      {entryTitle(collection, e.values, e.slug)}
                    </button>
                  </td>
                  <td>
                    <span className={`status-badge status-${e.status}`}>{t(`collections.${e.status}`)}</span>
                  </td>
                  <td>{new Date(e.updatedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <aside className="panel content-form" aria-label={t('collections.entryPanel')}>
        <div className="content-actions">
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen('new')}>
            {t('collections.newEntry', { name: collection.singular })}
          </Button>
          <Button size="sm" icon={Settings2} onClick={onStructure}>
            {t('collections.structure')}
          </Button>
        </div>
        {open ? (
          <EntryForm
            key={open === 'new' ? 'new' : open.id}
            collection={collection}
            entry={open === 'new' ? null : open}
            onSaved={(entry) => {
              setOpen(entry);
              void load();
            }}
            onClose={() => {
              setOpen(null);
              void load();
            }}
          />
        ) : (
          <p className="hint content-pick">{t('collections.pick', { name: collection.singular })}</p>
        )}
      </aside>
    </>
  );
}

const emptyInput = (c: Collection): EntryInput => ({
  slug: '',
  status: 'draft',
  values: Object.fromEntries(c.fields.map((f) => [f.id, null])),
});

function EntryForm(props: {
  collection: Collection;
  entry: Entry | null;
  onSaved: (entry: Entry) => void;
  onClose: () => void;
}) {
  const { collection, entry } = props;
  const site = useEditor((s) => s.doc);
  const [input, setInput] = useState<EntryInput>(() =>
    entry ? { slug: entry.slug, status: entry.status, values: entry.values } : emptyInput(collection),
  );
  /**
   * The slug follows the title while it is empty or has not been typed. A saved entry keeps its slug
   * (changing it changes the page's address): the Suggest button computes it again on demand.
   */
  const [slugTouched, setSlugTouched] = useState(entry !== null);
  const titleSlug = () => {
    const value = titleField ? input.values[titleField.id] : null;
    return slugOf(typeof value === 'string' ? value : '');
  };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleField = collection.fields.find((f) => f.type === 'text');

  const setValue = (field: Field, value: EntryValue | null) =>
    setInput((i) => ({
      ...i,
      values: { ...i.values, [field.id]: value },
      ...(!slugTouched && field === titleField && { slug: slugOf(typeof value === 'string' ? value : '') }),
    }));

  const run = async (action: () => Promise<Entry | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await action();
      if (saved) props.onSaved(saved);
      else props.onClose();
    } catch (e) {
      if (e instanceof ApiError && e.diagnostics.length)
        setErrors(Object.fromEntries(e.diagnostics.map((d) => [String(d.path), tm(d.message)])));
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = () => {
    const checked = checkEntry(site, collection, input.slug ? input : { ...input, slug: titleSlug() });
    if (!checked.ok) {
      setErrors(Object.fromEntries(checked.errors.map((e) => [e.path, tm(e.message)])));
      setMessage(t('collections.invalid'));
      return;
    }
    setErrors({});
    void run(() => saveEntry(site.id, collection.id, checked.entry, entry?.id));
  };

  const title = entry
    ? entryTitle(collection, entry.values, entry.slug)
    : t('collections.newEntry', { name: collection.singular });
  return (
    <section aria-label={title}>
      <h2 className="panel-title">{title}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {collection.fields.map((f) => (
          <EntryField
            key={f.id}
            field={f}
            value={input.values[f.id] ?? null}
            error={errors[`values.${f.id}`]}
            onChange={(v) => setValue(f, v)}
          />
        ))}
        <fieldset className="content-page">
          <legend>{t('collections.onTheSite')}</legend>
          <Row
            label={t('collections.slug')}
            error={errors.slug}
            help={t('collections.slugHelp', {
              url: `${site.settings.siteUrl ?? ''}/…/${input.slug || '…'}/`,
            })}
          >
            {(id) => (
              <>
                <input
                  id={id}
                  value={input.slug}
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    const slug = e.target.value.toLowerCase();
                    setSlugTouched(slug !== '');
                    setInput((i) => ({ ...i, slug }));
                  }}
                />
                <Button
                  size="sm"
                  icon={WandSparkles}
                  disabled={!titleSlug() || titleSlug() === input.slug}
                  onClick={() => setInput((i) => ({ ...i, slug: titleSlug() }))}
                >
                  {t('collections.suggestSlug')}
                </Button>
              </>
            )}
          </Row>
          <Row label={t('collections.status')} error={errors.status} help={t('collections.statusHelp')}>
            {(id) => (
              <select
                id={id}
                value={input.status}
                onChange={(e) => setInput((i) => ({ ...i, status: e.target.value as EntryInput['status'] }))}
              >
                <option value="draft">{t('collections.draft')}</option>
                <option value="ready">{t('collections.ready')}</option>
              </select>
            )}
          </Row>
        </fieldset>
        {message && (
          <p className="field-error" role="alert">
            {message}
          </p>
        )}
        <div className="dialog-actions">
          <Button type="submit" variant="primary" icon={Save} disabled={busy}>
            {t('collections.saveEntry')}
          </Button>
          {entry?.hasPrevious && (
            <Button
              icon={History}
              disabled={busy}
              onClick={() => void run(() => restoreEntry(site.id, collection.id, entry.id))}
            >
              {t('collections.restore')}
            </Button>
          )}
          {entry && (
            <Button
              variant="danger"
              icon={Trash2}
              disabled={busy}
              onClick={() => {
                if (confirm(t('collections.confirmDelete', { title })))
                  void run(async () => {
                    await deleteEntry(site.id, collection.id, entry.id);
                    return null;
                  });
              }}
            >
              {t('collections.deleteEntry')}
            </Button>
          )}
          <Button variant="ghost" onClick={props.onClose}>
            {t('collections.close')}
          </Button>
        </div>
      </form>
    </section>
  );
}

/** A labeled control of the entry form, with its help and its error. */
function Row(props: {
  label: string;
  error?: string | undefined;
  help?: string | undefined;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="field field-stack">
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      <div className="field-control">{props.children(id)}</div>
      {props.help && <span className="hint">{props.help}</span>}
      {props.error && (
        <span className="field-error" role="alert">
          {props.error}
        </span>
      )}
    </div>
  );
}

function EntryField(props: {
  field: Field;
  value: EntryValue | null;
  error?: string | undefined;
  onChange: (v: EntryValue | null) => void;
}) {
  const { field, value, onChange } = props;
  const label = `${field.label}${field.required ? ' *' : ''}`;
  const row = (control: (id: string) => React.ReactNode) => (
    <Row label={label} error={props.error} help={field.help}>
      {control}
    </Row>
  );
  const str = typeof value === 'string' ? value : '';
  switch (field.type) {
    case 'text':
      return row((id) => (
        <input
          id={id}
          value={str}
          maxLength={field.maxLength}
          autoCorrect="off"
          onChange={(e) => onChange(e.target.value)}
        />
      ));
    case 'longText':
      return row((id) => (
        <textarea
          id={id}
          rows={5}
          value={str}
          maxLength={field.maxLength}
          onChange={(e) => onChange(e.target.value)}
        />
      ));
    case 'richText':
      return (
        <>
          <RichTextField
            standalone
            paragraphs
            label={label}
            value={(value as Inline[][] | null) ?? []}
            onChange={(v) => {
              onChange(v as EntryValue);
              return { ok: true };
            }}
          />
          {props.error && <span className="field-error">{props.error}</span>}
        </>
      );
    case 'number':
      return row((id) => (
        <input
          id={id}
          type="number"
          min={field.min}
          max={field.max}
          step={10 ** -(field.decimals ?? 2)}
          value={typeof value === 'number' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.valueAsNumber)}
        />
      ));
    case 'boolean':
      return row((id) => (
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      ));
    case 'date':
    case 'dateTime':
      return row((id) => (
        <input
          id={id}
          type={field.type === 'date' ? 'date' : 'datetime-local'}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      ));
    case 'select':
      return row((id) => (
        <select id={id} value={str} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t('collections.none')}</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ));
    case 'reference':
      return row((id) => (
        <ReferenceSelect id={id} target={field.collection} value={str} onChange={onChange} />
      ));
    case 'link':
      return row((id) => <LinkInput id={id} value={value as Link | null} onChange={onChange} />);
    case 'image':
    case 'file':
      return row((id) => (
        <MediaInput id={id} pictures={field.type === 'image'} value={str} onChange={onChange} />
      ));
  }
}

function ReferenceSelect(props: {
  id: string;
  target: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const projectId = useEditor((s) => s.doc.id);
  const target = useEditor((s) => s.doc.collections?.find((c) => c.id === props.target));
  const [options, setOptions] = useState<Entry[]>([]);
  useEffect(() => {
    listEntries(projectId, props.target).then(setOptions, () => setOptions([]));
  }, [projectId, props.target]);
  return (
    <select id={props.id} value={props.value} onChange={(e) => props.onChange(e.target.value)}>
      <option value="">{t('collections.none')}</option>
      {target &&
        options.map((e) => (
          <option key={e.id} value={e.id}>
            {entryTitle(target, e.values, e.slug)}
          </option>
        ))}
    </select>
  );
}

function LinkInput(props: { id: string; value: Link | null; onChange: (v: Link | null) => void }) {
  const pages = useEditor((s) => s.doc.pages);
  const { value, onChange } = props;
  return (
    <div className="content-link">
      <select
        id={props.id}
        value={!value ? '' : value.kind === 'page' ? value.pageId : value.kind === 'url' ? ':url' : ''}
        onChange={(e) => {
          const v = e.target.value;
          onChange(
            !v ? null : v === ':url' ? { kind: 'url', href: 'https://' } : { kind: 'page', pageId: v },
          );
        }}
      >
        <option value="">{t('collections.none')}</option>
        <option value=":url">{t('link.url')}</option>
        <optgroup label={t('link.page')}>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title || p.slug || t('link.home')}
            </option>
          ))}
        </optgroup>
      </select>
      {value?.kind === 'url' && (
        <input
          aria-label={t('link.address')}
          value={value.href}
          onChange={(e) => onChange({ kind: 'url', href: e.target.value })}
        />
      )}
    </div>
  );
}

/**
 * A media of the library, or a new one: an upload adds it to the site, which is saved at once so that
 * the server knows it when the entry is saved.
 */
function MediaInput(props: {
  id: string;
  pictures: boolean;
  value: string;
  onChange: (v: string | null) => void;
}) {
  const store = useStore();
  const projectId = useEditor((s) => s.doc.id);
  const assets = useEditor((s) => s.doc.assets);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choices = Object.values(assets).filter((a) => (props.pictures ? isPicture(a) : a.kind !== 'font'));
  const current = assets[props.value];
  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const asset = await uploadMedia(projectId, file);
      const added = store.dispatch('addAsset', { asset }, t('collections.addMedia'));
      if (!added.ok) throw new Error(tm(added.error.message));
      await save(store);
      const failed = getSession().error;
      if (failed) throw new Error(failed.message);
      props.onChange(asset.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="content-media">
      {current && isPicture(current) && (
        <img className="asset-thumb" src={`.${mediaBase(projectId)}${current.file}`} alt="" />
      )}
      <select id={props.id} value={props.value} onChange={(e) => props.onChange(e.target.value || null)}>
        <option value="">{t('collections.none')}</option>
        {choices.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name || a.file}
          </option>
        ))}
      </select>
      <label className="field-check">
        {busy ? t('assetField.sending') : t('collections.upload')}
        <input
          type="file"
          disabled={busy}
          accept={props.pictures ? 'image/png,image/jpeg,image/webp,image/avif,image/svg+xml' : undefined}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </label>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
