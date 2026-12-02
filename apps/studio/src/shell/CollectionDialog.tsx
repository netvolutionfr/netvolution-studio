import { type Collection, collectionSchema, type Field, type FieldType, t, tm } from '@ns/core';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, IconButton } from '../ui/index.ts';
import { listEntries } from './api.ts';
import { slugOf } from './ContentSpace.tsx';
import { getSession, save } from './persistence.ts';
import { useEditor, useStore } from './store.ts';

const TYPES: FieldType[] = [
  'text',
  'longText',
  'richText',
  'number',
  'boolean',
  'date',
  'dateTime',
  'image',
  'file',
  'link',
  'select',
  'reference',
];

/** Stable id of a new field, from its label: `Prix TTC` → `prixTtc`; never one already taken. */
export function fieldIdOf(label: string, taken: Set<string>) {
  const words = slugOf(label).split('-').filter(Boolean);
  let base = words
    .map((w, i) => (i ? w[0]?.toUpperCase() + w.slice(1) : w))
    .join('')
    .slice(0, 36);
  if (!/^[a-z]/.test(base)) base = `field${base}`.slice(0, 36);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`;
  return id;
}

type Draft = Field;

/** Ids of the fields not saved yet follow their names (`Prix TTC` → `prixTtc`); saved ids never change. */
function named(fields: Draft[], saved: Collection | undefined): Draft[] {
  const kept = new Set(fields.filter((f) => saved?.fields.some((s) => s.id === f.id)).map((f) => f.id));
  const taken = new Set(kept);
  return fields.map((f) => {
    if (kept.has(f.id)) return f;
    const id = fieldIdOf(f.label, taken);
    taken.add(id);
    return { ...f, id };
  });
}

const withType = (f: Draft, type: FieldType, collections: Collection[]): Draft => {
  const base = { id: f.id, label: f.label, ...(f.required && { required: true }) };
  if (type === 'select') return { ...base, type, options: [{ value: 'option-1', label: 'Option 1' }] };
  if (type === 'reference') return { ...base, type, collection: collections[0]?.id ?? '' };
  return { ...base, type } as Draft;
};

/**
 * Structure of a collection (CO-07): its names and fields. Saving it saves the project, so that the
 * server brings the database to it; the type of a field already saved cannot change (ADR-0032).
 */
export function CollectionDialog(props: {
  initial: Collection | null;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const store = useStore();
  const projectId = useEditor((s) => s.doc.id);
  const collections = useEditor((s) => s.doc.collections) ?? [];
  const saved = useEditor((s) => s.savedDoc.collections?.find((c) => c.id === props.initial?.id));
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(props.initial?.name ?? '');
  const [singular, setSingular] = useState(props.initial?.singular ?? '');
  const [fields, setFields] = useState<Draft[]>(props.initial?.fields ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Number of entries with a value, by field id: what a removal would set aside. */
  const [filled, setFilled] = useState<Record<string, number>>({});
  const [entryCount, setEntryCount] = useState(0);
  /** The field just added, whose name gets the focus. */
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    if (!saved) return;
    listEntries(projectId, saved.id).then(
      (list) => {
        setEntryCount(list.length);
        setFilled(
          Object.fromEntries(
            saved.fields.map((f) => [f.id, list.filter((e) => e.values[f.id] != null).length]),
          ),
        );
      },
      () => {},
    );
  }, [projectId, saved]);

  const others = collections.filter((c) => c.id !== props.initial?.id);
  const update = (i: number, next: Draft) => setFields((list) => list.map((f, j) => (j === i ? next : f)));
  const move = (i: number, by: number) =>
    setFields((list) => {
      const next = [...list];
      const [f] = next.splice(i, 1);
      if (f) next.splice(i + by, 0, f);
      return next;
    });

  const apply = async (run: () => ReturnType<typeof store.dispatch>, id: string) => {
    const result = run();
    if (!result.ok) return setError(tm(result.error.message));
    setBusy(true);
    await save(store);
    setBusy(false);
    const failed = getSession().error;
    if (failed) return setError(failed.message);
    props.onDone(id);
  };

  const submit = () => {
    const taken = new Set(collections.map((c) => c.id));
    let id = props.initial?.id ?? slugOf(name).slice(0, 40);
    if (!props.initial) {
      if (!/^[a-z]/.test(id)) id = `c-${id}`.slice(0, 40);
      const base = id;
      for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 36)}-${n}`;
    }
    const collection = {
      id,
      name: name.trim(),
      singular: singular.trim() || name.trim(),
      fields: named(fields, saved),
    };
    const parsed = collectionSchema.safeParse(collection);
    if (!parsed.success) return setError(t('collections.structureInvalid'));
    void apply(
      () => store.dispatch('setCollection', { collection: parsed.data }, t('collections.structure')),
      id,
    );
  };

  const remove = () => {
    if (!props.initial) return;
    if (!confirm(t('collections.confirmRemove', { name: props.initial.name, count: entryCount }))) return;
    const id = props.initial.id;
    void apply(
      () => store.dispatch('removeCollection', { id }, t('collections.remove')),
      others[0]?.id ?? '',
    );
  };

  return (
    <dialog
      ref={dialog}
      className="ui-dialog collection-dialog"
      aria-labelledby="collection-dialog-title"
      onClose={props.onClose}
    >
      <h2 id="collection-dialog-title">
        {props.initial ? t('collections.structureOf', { name: props.initial.name }) : t('collections.new')}
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="collection-names">
          <label className="field field-stack">
            <span className="field-label">{t('collections.name')}</span>
            <input
              required
              maxLength={120}
              value={name}
              placeholder={t('collections.namePlaceholder')}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field field-stack">
            <span className="field-label">{t('collections.singular')}</span>
            <input
              maxLength={120}
              value={singular}
              placeholder={t('collections.singularPlaceholder')}
              onChange={(e) => setSingular(e.target.value)}
            />
          </label>
        </div>
        <h3>{t('collections.fields')}</h3>
        <ol className="collection-fields">
          {fields.map((f, i) => {
            const locked = saved?.fields.some((s) => s.id === f.id) ?? false;
            return (
              <li key={f.id} className="collection-field">
                <input
                  aria-label={t('collections.fieldLabel')}
                  required
                  maxLength={120}
                  value={f.label}
                  placeholder={t('collections.newField')}
                  autoCorrect="off"
                  autoFocus={f.id === added}
                  onChange={(e) => update(i, { ...f, label: e.target.value })}
                />
                <select
                  aria-label={t('collections.fieldType')}
                  value={f.type}
                  disabled={locked}
                  title={locked ? t('collections.typeLocked') : undefined}
                  onChange={(e) =>
                    update(i, withType(f, e.target.value as FieldType, others.length ? others : collections))
                  }
                >
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`collections.types.${type}`)}
                    </option>
                  ))}
                </select>
                <label className="field-check">
                  <input
                    type="checkbox"
                    checked={f.required === true}
                    onChange={(e) => {
                      const { required: _, ...rest } = f;
                      update(i, (e.target.checked ? { ...rest, required: true } : rest) as Draft);
                    }}
                  />
                  {t('collections.required')}
                </label>
                <IconButton
                  label={t('collections.moveUp')}
                  icon={ArrowUp}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                />
                <IconButton
                  label={t('collections.moveDown')}
                  icon={ArrowDown}
                  disabled={i === fields.length - 1}
                  onClick={() => move(i, 1)}
                />
                <IconButton
                  label={t('collections.removeField', { label: f.label })}
                  icon={Trash2}
                  onClick={() => {
                    const count = filled[f.id] ?? 0;
                    if (!count || confirm(t('collections.confirmRemoveField', { label: f.label, count })))
                      setFields((list) => list.filter((_, j) => j !== i));
                  }}
                />
                <FieldSettings
                  field={f}
                  collections={others.length ? others : collections}
                  onChange={(next) => update(i, next)}
                  locked={locked}
                />
              </li>
            );
          })}
        </ol>
        <Button
          size="sm"
          icon={Plus}
          onClick={() => {
            // A provisional id; a new field gets its id from its name when the structure is saved.
            const id = fieldIdOf('new', new Set(fields.map((f) => f.id)));
            setAdded(id);
            setFields((list) => [...list, { id, label: '', type: 'text' }]);
          }}
        >
          {t('collections.addField')}
        </Button>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {props.initial && (
            <Button variant="danger" icon={Trash2} disabled={busy} onClick={remove}>
              {t('collections.remove')}
            </Button>
          )}
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            {t('collections.cancel')}
          </Button>
          <Button type="submit" variant="primary" icon={Save} disabled={busy || !name.trim()}>
            {t('collections.saveStructure')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** Settings of one field type: maximum length, bounds, options, referenced collection. */
function FieldSettings(props: {
  field: Draft;
  collections: Collection[];
  locked: boolean;
  onChange: (f: Draft) => void;
}) {
  const { field: f, onChange } = props;
  const num = (v: string) => (v === '' ? undefined : Number(v));
  const set = (patch: Record<string, unknown>) => {
    const next = { ...f, ...patch } as Record<string, unknown>;
    for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k];
    onChange(next as Draft);
  };
  if (f.type === 'text' || f.type === 'longText')
    return (
      <label className="field-check collection-setting">
        {t('collections.maxLength')}
        <input
          type="number"
          min={1}
          value={f.maxLength ?? ''}
          onChange={(e) => set({ maxLength: num(e.target.value) })}
        />
      </label>
    );
  if (f.type === 'number')
    return (
      <div className="collection-setting">
        <label className="field-check">
          {t('collections.min')}
          <input
            className="collection-number"
            type="number"
            value={f.min ?? ''}
            onChange={(e) => set({ min: num(e.target.value) })}
          />
        </label>
        <label className="field-check">
          {t('collections.max')}
          <input
            className="collection-number"
            type="number"
            value={f.max ?? ''}
            onChange={(e) => set({ max: num(e.target.value) })}
          />
        </label>
        <label className="field-check">
          {t('collections.decimals')}
          <input
            type="number"
            min={0}
            max={6}
            value={f.decimals ?? 2}
            onChange={(e) => set({ decimals: num(e.target.value) })}
          />
        </label>
      </div>
    );
  if (f.type === 'select') return <OptionsSetting field={f} onChange={(options) => set({ options })} />;
  if (f.type === 'reference')
    return (
      <label className="field-check collection-setting">
        {t('collections.referenceTo')}
        <select
          value={f.collection}
          disabled={props.locked}
          onChange={(e) => set({ collection: e.target.value })}
        >
          {props.collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
    );
  return null;
}

/** One option per line; the options are rebuilt when the text area is left. */
function OptionsSetting(props: {
  field: Extract<Draft, { type: 'select' }>;
  onChange: (options: { value: string; label: string }[]) => void;
}) {
  const { field: f } = props;
  const [text, setText] = useState(() => f.options.map((o) => o.label).join('\n'));
  return (
    <label className="field field-stack collection-setting">
      <span className="field-label">{t('collections.options')}</span>
      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const taken = new Set<string>();
          const labels = text
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          const options = labels.map((label, i) => {
            // Values stay those already saved, by position: renaming an option keeps the entries' choice.
            let value = f.options[i]?.value ?? (slugOf(label).slice(0, 36) || `option-${i + 1}`);
            for (let n = 2; taken.has(value); n++) value = `${slugOf(label).slice(0, 36) || 'option'}-${n}`;
            taken.add(value);
            return { value, label: label.slice(0, 120) };
          });
          if (options.length) props.onChange(options);
          setText(options.map((o) => o.label).join('\n'));
        }}
      />
      <span className="hint">{t('collections.optionsHelp')}</span>
    </label>
  );
}
