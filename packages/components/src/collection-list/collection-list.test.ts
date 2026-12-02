import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Collection, createEditorStore, type Entry, loadSite, type Site, tm } from '@ns/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DocumentView } from '../DocumentView.tsx';
import { registry } from '../definitions.ts';

const products: Collection = {
  id: 'products',
  name: 'Products',
  singular: 'Product',
  fields: [
    { id: 'name', label: 'Name', type: 'text' },
    { id: 'price', label: 'Price', type: 'number', decimals: 2 },
    { id: 'photo', label: 'Photo', type: 'image' },
  ],
};
const entry = (id: string, name: string, price: number | null, updatedAt: string): Entry => ({
  id,
  slug: name.toLowerCase(),
  status: 'ready',
  values: { name, price, photo: null },
  createdAt: updatedAt,
  updatedAt,
  hasPrevious: false,
});
const entries = {
  products: [
    entry('eaaaaaaaaaa', 'Chair', 12.5, '2026-01-01T00:00:00Z'),
    entry('ebbbbbbbbbb', 'Table', 120, '2026-02-01T00:00:00Z'),
    entry('ecccccccccc', 'Lamp', null, '2026-03-01T00:00:00Z'),
  ],
};

/** A site with a list of products on its home page, its card proposed by `setListCollection`. */
function withList() {
  const file = join(import.meta.dirname, '../../../../fixtures/blank.json');
  const r = loadSite(JSON.parse(readFileSync(file, 'utf8')), registry);
  if (!r.ok) throw new Error('fixture');
  const store = createEditorStore({ ...r.doc, collections: [products] }, registry);
  const root = r.doc.pages[0]?.rootId as string;
  const inserted = store.dispatch('insertNode', { parentId: root, index: 0, type: 'collection-list' });
  const list = inserted.ok ? (inserted.created?.[0] as string) : '';
  const set = store.dispatch('setListCollection', { id: list, collection: 'products' });
  expect(set.ok ? 'ok' : tm(set.error.message)).toBe('ok');
  return { store, list };
}
const html = (site: Site, list?: Record<string, Entry[]>) =>
  renderToStaticMarkup(createElement(DocumentView, { site, pageId: site.pages[0]?.id ?? '', entries: list }));

describe('collection list (CO-04)', () => {
  it('proposes a card bound to the fields, with their labels as placeholders', () => {
    const { store, list } = withList();
    const doc = store.getState().doc;
    const card = doc.nodes[doc.nodes[list]?.children[0] as string];
    const kids = card?.children.map((id) => doc.nodes[id]) ?? [];
    expect(kids.map((n) => [n?.type, n?.bindings])).toEqual([
      ['image', { assetId: { field: 'photo' } }],
      ['heading', { text: { field: 'name' } }],
      ['text', { content: { field: 'price' } }],
    ]);
    expect(html(doc)).toContain('>Name</h3>');
  });

  it('repeats its card per entry, sorted, filtered and limited', () => {
    const { store, list } = withList();
    const rendered = () => html(store.getState().doc, entries);
    // Default: last changed first.
    expect(
      rendered()
        .match(/<h3[^>]*>[^<]+/g)
        ?.map((h) => h.replace(/.*>/, '')),
    ).toEqual(['Lamp', 'Table', 'Chair']);
    // Numbers in the site language; an empty field keeps the placeholder.
    expect(rendered()).toContain('12,5');
    expect(rendered()).toContain('>Price</p>');
    store.dispatch('updateNodeProps', { id: list, props: { sortBy: 'name', sortDir: 'asc', limit: 2 } });
    expect(
      rendered()
        .match(/<h3[^>]*>[^<]+/g)
        ?.map((h) => h.replace(/.*>/, '')),
    ).toEqual(['Chair', 'Lamp']);
    store.dispatch('updateNodeProps', {
      id: list,
      props: { filterField: 'price', filterOp: 'after', filterValue: '20' },
    });
    expect(
      rendered()
        .match(/<h3[^>]*>[^<]+/g)
        ?.map((h) => h.replace(/.*>/, '')),
    ).toEqual(['Table']);
  });

  it('refuses bindings outside a list and a removed collection still listed', () => {
    const { store, list } = withList();
    const doc = store.getState().doc;
    const root = doc.pages[0]?.rootId as string;
    const r = store.dispatch('insertTree', {
      parentId: root,
      index: 0,
      tree: { type: 'heading', bindings: { text: { field: 'name' } } },
    });
    expect(r.ok).toBe(false);
    expect(store.dispatch('removeCollection', { id: 'products' }).ok).toBe(false);
    expect(store.dispatch('removeNode', { id: list }).ok).toBe(true);
    expect(store.dispatch('removeCollection', { id: 'products' }).ok).toBe(true);
  });

  it('unbinds a property: its placeholder shows again', () => {
    const { store, list } = withList();
    const doc = store.getState().doc;
    const heading = doc.nodes[doc.nodes[list]?.children[0] as string]?.children[1] as string;
    expect(store.dispatch('setBinding', { id: heading, prop: 'text', field: null }).ok).toBe(true);
    expect(html(store.getState().doc, entries)).not.toContain('Chair');
  });
});
