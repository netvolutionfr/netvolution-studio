import { registry } from '@ns/components';
import {
  type Collection,
  type CommandResult,
  canBind,
  collectionById,
  contentText,
  type DocNode,
  type Entry,
  type Link,
  type PropField,
  parentOf,
  type Site,
  t,
} from '@ns/core';
import { ArrowDown, ArrowUp, Link2, Plus, Trash2, Unlink } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button, IconButton } from '../ui/index.ts';
import { AssetField } from './AssetField.tsx';
import { AssetsField } from './AssetsField.tsx';
import { listEntries } from './api.ts';
import { entryTitle } from './ContentSpace.tsx';
import { useEditing } from './editing.ts';
import { useEntries } from './entries.ts';
import { Field, TextField } from './fields.tsx';
import { type Inline, RichTextField, type RichValue } from './RichTextField.tsx';
import { useEditor, useStore } from './store.ts';

/** Stable empty list: a selector must not return a new array on each call. */
const NONE: never[] = [];

/** Content controls generated from the component's `fields`. */
/** `onSet` replaces the default `updateNodeProps` (e.g. a shared component's parameter). */
export type PropSetter = (prop: string, value: unknown, label: string) => CommandResult;

export function PropFields({
  node,
  fields,
  onSet,
}: {
  node: DocNode;
  fields: readonly PropField[];
  onSet?: PropSetter | undefined;
}) {
  return (
    <>
      {fields.map((f) => (
        <PropControl key={`${node.id}-${f.prop}`} node={node} field={f} onSet={onSet} />
      ))}
    </>
  );
}

function PropControl({
  node,
  field,
  onSet,
}: {
  node: DocNode;
  field: PropField;
  onSet?: PropSetter | undefined;
}) {
  const store = useStore();
  const id = useId();
  const value = node.props[field.prop];
  const editing = useEditing() === node.id && registry.get(node.type)?.inline?.prop === field.prop;
  // Props that follow this one while unchanged by hand (`follows`), updated in the same command.
  const followers = (v: unknown) =>
    Object.fromEntries(
      (registry.get(node.type)?.fields ?? []).flatMap((f) =>
        'follows' in f &&
        f.follows === field.prop &&
        node.props[f.prop] === identifier(value) &&
        identifier(v)
          ? [[f.prop, identifier(v)]]
          : [],
      ),
    );
  const set = (v: unknown) =>
    onSet
      ? onSet(field.prop, v, field.label)
      : store.dispatch(
          'updateNodeProps',
          { id: node.id, props: { ...followers(v), [field.prop]: v } },
          field.label,
        );

  if (editing)
    return (
      <Field label={field.label} stack>
        <p className="hint">{t('inspector.editingInPlace')}</p>
      </Field>
    );
  return (
    <Bindable node={node} field={field}>
      <Control node={node} field={field} id={id} value={value} set={set} onSet={onSet} />
    </Bindable>
  );
}

/**
 * The collection whose entries feed a node: the one of the nearest collection list around it, else the
 * collection of the detail page it is on (CO-05).
 */
function scopeOf(doc: Site, id: string): Collection | undefined {
  let root = id;
  for (let node = parentOf(doc, id); node; node = parentOf(doc, node.id)) {
    if (node.type === 'collection-list')
      return typeof node.props.collection === 'string'
        ? collectionById(doc, node.props.collection)
        : undefined;
    root = node.id;
  }
  const detail = doc.pages.find((p) => p.rootId === root)?.detail;
  return detail && collectionById(doc, detail.collection);
}

/**
 * Inside a collection list, a content property can take its value from a field of the entry (CO-03):
 * bound, it shows the field and an Unbind button; otherwise its control and a choice of fields.
 */
function Bindable({ node, field, children }: { node: DocNode; field: PropField; children: React.ReactNode }) {
  const store = useStore();
  const collection = useEditor((s) => scopeOf(s.doc, node.id));
  const fields = collection?.fields.filter((f) => canBind(field, f)) ?? [];
  const bound = node.bindings?.[field.prop];
  const bind = (value: string | null) =>
    store.dispatch('setBinding', { id: node.id, prop: field.prop, field: value }, t('inspector.bind'));
  if (!collection || (!fields.length && !bound)) return <>{children}</>;
  if (bound) {
    const target = collection.fields.find((f) => f.id === bound.field);
    return (
      <Field label={field.label} stack>
        <div className="binding">
          <Link2 size={14} aria-hidden />
          <span className="binding-field">
            {t('inspector.boundTo', { field: target?.label ?? bound.field })}
          </span>
          <IconButton
            size="sm"
            label={t('inspector.unbind', { label: field.label })}
            icon={Unlink}
            onClick={() => bind(null)}
          />
        </div>
      </Field>
    );
  }
  return (
    <>
      {children}
      <select
        className="binding-choice"
        aria-label={t('inspector.bindLabel', { label: field.label })}
        value=""
        onChange={(e) => e.target.value && bind(e.target.value)}
      >
        <option value="">{t('inspector.bindTo')}</option>
        {fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
      </select>
    </>
  );
}

function Control({
  node,
  field,
  id,
  value,
  set,
  onSet,
}: {
  node: DocNode;
  field: PropField;
  id: string;
  value: unknown;
  set: (v: unknown) => CommandResult;
  onSet?: PropSetter | undefined;
}) {
  const store = useStore();
  if (field.kind === 'stringList' && field.when && node.props[field.when.prop] !== field.when.equals)
    return null;
  switch (field.kind) {
    case 'text':
    case 'textarea':
      return (
        <>
          <TextField
            label={field.label}
            value={String(value ?? '')}
            multiline={field.kind === 'textarea'}
            onChange={set}
          />
          {field.hint && <p className="hint">{field.hint}</p>}
        </>
      );
    case 'stringList':
      return <StringListField label={field.label} value={(value as string[]) ?? []} onChange={set} />;
    case 'keyValues':
      return (
        <KeyValuesField
          label={field.label}
          hint={field.hint}
          value={(value as { name: string; value: string }[]) ?? []}
          onChange={set}
        />
      );
    case 'link':
      return (
        <LinkField
          label={field.label}
          value={(value as Link | null | undefined) ?? null}
          optional={field.optional === true}
          onChange={set}
        />
      );
    case 'menu':
      return <MenuField id={id} label={field.label} value={value as string | null} onChange={set} />;
    case 'collection':
      return (
        <CollectionField
          id={id}
          label={field.label}
          value={value as string | null}
          onChange={(collection) =>
            store.dispatch('setListCollection', { id: node.id, collection }, field.label)
          }
        />
      );
    case 'collectionField':
      return (
        <CollectionFieldField id={id} node={node} field={field} value={String(value ?? '')} onChange={set} />
      );
    case 'filterValue':
      return (
        <FilterValueField id={id} node={node} field={field} value={String(value ?? '')} onChange={set} />
      );
    case 'asset':
      return <AssetField node={node} prop={field.prop} label={field.label} onSet={onSet} />;
    case 'assets':
      return (
        <AssetsField
          label={field.label}
          value={(value as { assetId: string; alt: string; caption?: string }[]) ?? []}
          onChange={set}
        />
      );
    case 'richText':
      return (
        <RichTextField
          label={field.label}
          value={(value as RichValue) ?? []}
          paragraphs={field.paragraphs === true}
          onChange={set}
        />
      );
    case 'richTextList':
      return <ListItemsField label={field.label} value={(value as Inline[][]) ?? []} onChange={set} />;
    case 'boolean':
      return (
        <div className="field field-boolean">
          <label className="field-check">
            <input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} />
            {field.label}
          </label>
        </div>
      );
    case 'number':
      return (
        <Field label={field.label} htmlFor={id}>
          <input
            id={id}
            type="number"
            min={field.min}
            max={field.max}
            step={field.step}
            value={typeof value === 'number' ? value : ''}
            onChange={(e) =>
              // Empty: null, accepted only by nullable props (inherit from the larger screen).
              e.target.value === ''
                ? set(null)
                : !Number.isNaN(e.target.valueAsNumber) && set(e.target.valueAsNumber)
            }
          />
        </Field>
      );
    case 'select':
      return (
        <Field label={field.label} htmlFor={id}>
          <select
            id={id}
            value={field.options.findIndex((o) => o.value === value)}
            onChange={(e) => set(field.options[Number(e.target.value)]?.value)}
          >
            {field.options.map((o, i) => (
              <option key={String(o.value)} value={i}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      );
  }
}

/** Option value of an entry link; `entry:` never starts a page id. */
export const entryOption = (link: { collection: string; entryId: string }) =>
  `entry:${link.collection}:${link.entryId}`;
export const fromEntryOption = (v: string): Link => {
  const [, collection = '', entryId = ''] = v.split(':');
  return { kind: 'entry', collection, entryId };
};

/** Option groups of the entries a link can target: those of collections with a detail page (CO-05). */
export function EntryOptions() {
  const doc = useEditor((s) => s.doc);
  const saved = useEditor((s) => s.savedDoc.collections);
  const entries = useEntries(doc.id, saved);
  return (doc.collections ?? [])
    .filter((c) => doc.pages.some((p) => p.detail?.collection === c.id) && entries[c.id]?.length)
    .map((c) => (
      <optgroup key={c.id} label={t('link.entry', { name: c.name })}>
        {(entries[c.id] ?? []).map((e) => (
          <option key={e.id} value={entryOption({ collection: c.id, entryId: e.id })}>
            {entryTitle(c, e.values, e.slug)}
            {e.status === 'draft' ? t('link.draft') : ''}
          </option>
        ))}
      </optgroup>
    ));
}

/** External URL, a page of the site (follows its slug), a file or an entry (its detail page). */
export function LinkField(props: {
  label: string;
  /** null: no link (only when `optional`). */
  value: Link | null;
  optional?: boolean;
  onChange: (v: Link | null) => { ok: boolean };
}) {
  const id = useId();
  const pages = useEditor((s) => s.doc.pages);
  const assets = useEditor((s) => s.doc.assets);
  const pageId = useEditor((s) => s.pageId);
  const { value, onChange } = props;
  // Option values: '' = URL, ':none', a page id, or `asset:<id>` (page ids never contain ':').
  const selected = !value
    ? ':none'
    : value.kind === 'page'
      ? value.pageId
      : value.kind === 'asset'
        ? `asset:${value.assetId}`
        : value.kind === 'entry'
          ? entryOption(value)
          : '';
  const files = Object.values(assets).filter((a) => a.kind === 'file');
  return (
    <>
      <Field label={props.label} htmlFor={id}>
        <select
          id={id}
          value={selected}
          onChange={(e) => {
            const v = e.target.value;
            onChange(
              v === ':none'
                ? null
                : !v
                  ? { kind: 'url', href: '#' }
                  : v.startsWith('asset:')
                    ? { kind: 'asset', assetId: v.slice(6) }
                    : v.startsWith('entry:')
                      ? fromEntryOption(v)
                      : { kind: 'page', pageId: v },
            );
          }}
        >
          {props.optional && <option value=":none">{t('link.none')}</option>}
          <option value="">{t('link.url')}</option>
          <optgroup label={t('link.page')}>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title || p.slug || t('link.home')}
                {p.id === pageId ? t('link.thisPage') : ''}
              </option>
            ))}
          </optgroup>
          {files.length > 0 && (
            <optgroup label={t('link.file')}>
              {files.map((a) => (
                <option key={a.id} value={`asset:${a.id}`}>
                  {a.name || a.file}
                </option>
              ))}
            </optgroup>
          )}
          <EntryOptions />
        </select>
      </Field>
      {value?.kind === 'url' && (
        <TextField
          label={t('link.address')}
          value={value.href}
          onChange={(href) => onChange({ kind: 'url', href })}
        />
      )}
    </>
  );
}

function MenuField(props: {
  id: string;
  label: string;
  value: string | null;
  onChange: (v: string | null) => unknown;
}) {
  const menus = useEditor((s) => s.doc.menus) ?? NONE;
  return (
    <Field label={props.label} htmlFor={props.id}>
      <select
        id={props.id}
        value={props.value ?? ''}
        onChange={(e) => props.onChange(e.target.value || null)}
      >
        <option value="">{t('menuField.none')}</option>
        {menus.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name || m.id}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** List items (List component): one rich text line each, reordered, added and removed. */
function ListItemsField(props: {
  label: string;
  value: Inline[][];
  onChange: (v: Inline[][]) => CommandResult;
}) {
  const items = props.value;
  const lang = useEditor((s) => s.doc.settings.lang);
  const move = (i: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(i, 1);
    if (item) next.splice(to, 0, item);
    return props.onChange(next);
  };
  return (
    <fieldset className="list-items">
      <legend>{props.label}</legend>
      {items.map((runs, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: items have no identity; edited in place, in order.
        <div className="list-item" key={i}>
          <RichTextField
            label={t('listField.item', { n: i + 1 })}
            value={runs}
            onChange={(v) => props.onChange(items.map((x, j) => (j === i ? (v as Inline[]) : x)))}
          />
          <div className="inspector-actions" role="toolbar" aria-label={t('listField.actions', { n: i + 1 })}>
            <IconButton
              size="sm"
              label={t('listField.moveUp', { n: i + 1 })}
              icon={ArrowUp}
              disabled={i === 0}
              onClick={() => move(i, i - 1)}
            />
            <IconButton
              size="sm"
              label={t('listField.moveDown', { n: i + 1 })}
              icon={ArrowDown}
              disabled={i === items.length - 1}
              onClick={() => move(i, i + 1)}
            />
            <IconButton
              size="sm"
              variant="danger"
              label={t('listField.remove', { n: i + 1 })}
              icon={Trash2}
              disabled={items.length <= 1}
              onClick={() => props.onChange(items.filter((_, j) => j !== i))}
            />
          </div>
        </div>
      ))}
      <Button
        size="sm"
        icon={Plus}
        onClick={() => props.onChange([...items, [{ text: contentText(lang)('content.list.new') }]])}
      >
        {t('listField.add')}
      </Button>
    </fieldset>
  );
}

/** Identifier derived from a label (e.g. a form field's name): no accents, lowercase, dashes. */
const identifier = (text: unknown) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 64);

/** A list of short texts, each in its own field, removable, with an Add button. */
function StringListField(props: {
  label: string;
  value: string[];
  onChange: (v: string[]) => CommandResult;
}) {
  const items = props.value;
  // New choices are site content: in the site's language (ADR-0024).
  const lang = useEditor((s) => s.doc.settings.lang);
  return (
    <fieldset className="list-items">
      <legend>{props.label}</legend>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: items have no identity; edited in place, in order.
        <div className="list-item" key={i}>
          <TextField
            label={t('stringList.item', { n: i + 1 })}
            value={item}
            onChange={(v) => props.onChange(items.map((x, j) => (j === i ? v : x)))}
          />
          <IconButton
            size="sm"
            variant="danger"
            label={t('stringList.remove', { n: i + 1 })}
            icon={Trash2}
            onClick={() => props.onChange(items.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <Button
        size="sm"
        icon={Plus}
        onClick={() =>
          props.onChange([...items, contentText(lang)('content.form.choice', { n: items.length + 1 })])
        }
      >
        {t('stringList.add')}
      </Button>
    </fieldset>
  );
}

/** Name/value pairs (hidden fields of a form). */
function KeyValuesField(props: {
  label: string;
  hint?: string | undefined;
  value: { name: string; value: string }[];
  onChange: (v: { name: string; value: string }[]) => CommandResult;
}) {
  const pairs = props.value;
  const update = (i: number, patch: Partial<{ name: string; value: string }>) =>
    props.onChange(pairs.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <fieldset className="list-items">
      <legend>{props.label}</legend>
      {props.hint && <p className="hint">{props.hint}</p>}
      {pairs.map((pair, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: pairs have no identity; edited in place, in order.
        <div className="list-item" key={i}>
          <TextField
            label={t('keyValues.name', { n: i + 1 })}
            value={pair.name}
            onChange={(name) => update(i, { name })}
          />
          <TextField
            label={t('keyValues.value', { n: i + 1 })}
            value={pair.value}
            onChange={(value) => update(i, { value })}
          />
          <IconButton
            size="sm"
            variant="danger"
            label={t('keyValues.remove', { n: i + 1 })}
            icon={Trash2}
            onClick={() => props.onChange(pairs.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <Button
        size="sm"
        icon={Plus}
        disabled={pairs.length >= 10}
        onClick={() => props.onChange([...pairs, { name: `field${pairs.length + 1}`, value: '' }])}
      >
        {t('keyValues.add')}
      </Button>
    </fieldset>
  );
}

function CollectionField(props: {
  id: string;
  label: string;
  value: string | null;
  onChange: (v: string | null) => unknown;
}) {
  const collections = useEditor((s) => s.doc.collections) ?? NONE;
  return (
    <Field label={props.label} htmlFor={props.id}>
      <select
        id={props.id}
        value={props.value ?? ''}
        onChange={(e) => props.onChange(e.target.value || null)}
      >
        <option value="">{t('collectionField.none')}</option>
        {collections.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A field of the list's collection (sort, filter). */
function CollectionFieldField(props: {
  id: string;
  node: DocNode;
  field: Extract<PropField, { kind: 'collectionField' }>;
  value: string;
  onChange: (v: string) => unknown;
}) {
  const collection = useEditor((s) =>
    typeof props.node.props.collection === 'string'
      ? collectionById(s.doc, props.node.props.collection)
      : undefined,
  );
  if (!collection) return null;
  return (
    <Field label={props.field.label} htmlFor={props.id}>
      <select id={props.id} value={props.value} onChange={(e) => props.onChange(e.target.value)}>
        {props.field.none && <option value="">{t('collectionField.noFilter')}</option>}
        {props.field.system && (
          <>
            <option value="updatedAt">{t('collectionField.updatedAt')}</option>
            <option value="createdAt">{t('collectionField.createdAt')}</option>
          </>
        )}
        {collection.fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** The value a filter compares with: a control that follows the type of the filtered field. */
function FilterValueField(props: {
  id: string;
  node: DocNode;
  field: Extract<PropField, { kind: 'filterValue' }>;
  value: string;
  onChange: (v: string) => unknown;
}) {
  const { id, node, value, onChange } = props;
  const site = useEditor((s) => s.doc);
  const collection =
    typeof node.props.collection === 'string' ? collectionById(site, node.props.collection) : undefined;
  const target = collection?.fields.find((f) => f.id === node.props[props.field.field]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const referenced = target?.type === 'reference' ? target.collection : null;
  useEffect(() => {
    if (referenced) void listEntries(site.id, referenced).then(setEntries, () => setEntries([]));
  }, [site.id, referenced]);
  // Compared with the entry of the detail page: no value to type.
  if (!target || node.props.filterOp === 'sameAs' || node.props.filterOp === 'refersTo') return null;
  const choices =
    target.type === 'select'
      ? target.options.map((o) => ({ value: o.value, label: o.label }))
      : target.type === 'boolean'
        ? [
            { value: 'true', label: t('collectionField.yes') },
            { value: 'false', label: t('collectionField.no') },
          ]
        : target.type === 'reference'
          ? entries.map((e) => {
              const c = collectionById(site, target.collection);
              return { value: e.id, label: c ? entryTitle(c, e.values, e.slug) : e.slug };
            })
          : null;
  return (
    <Field label={props.field.label} htmlFor={id}>
      {choices ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="" />
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type={target.type === 'date' ? 'date' : target.type === 'number' ? 'number' : 'text'}
          value={value}
          maxLength={200}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}
