import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Collection,
  checkSite,
  createEditorStore,
  type Entry,
  linkHref,
  loadSite,
  renderedPages,
  type Site,
  tm,
} from '@ns/core';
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
    {
      id: 'kind',
      label: 'Kind',
      type: 'select',
      options: [
        { value: 'seat', label: 'Seat' },
        { value: 'other', label: 'Other' },
      ],
    },
  ],
};
const entry = (id: string, name: string, price: number | null, updatedAt: string): Entry => ({
  id,
  slug: name.toLowerCase(),
  status: 'ready',
  values: { name, price, photo: null, kind: name === 'Table' ? 'other' : 'seat' },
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

/** The list's site plus a `products` page made the detail page of the products, a heading bound to the name. */
function withDetail() {
  const { store, list } = withList();
  const created = store.dispatch('createPage', {
    title: 'Product',
    slug: 'products',
    tree: { type: 'container' },
  });
  const pageId = created.ok ? (created.page as string) : '';
  expect(store.dispatch('updatePage', { id: pageId, detail: { collection: 'products' } }).ok).toBe(true);
  const root = store.getState().doc.pages.find((p) => p.id === pageId)?.rootId as string;
  const bound = store.dispatch('insertTree', {
    parentId: root,
    index: 0,
    tree: { type: 'heading', props: { level: 1, text: 'Name' }, bindings: { text: { field: 'name' } } },
  });
  expect(bound.ok ? 'ok' : tm(bound.error.message)).toBe('ok');
  return { store, list, pageId, root };
}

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

describe('detail pages (CO-05)', () => {
  it('renders the page with its entry, one page per ready entry with the fields as SEO', () => {
    const { store, pageId } = withDetail();
    const site = store.getState().doc;
    const chair = entries.products[0] as Entry;
    const entry = { collection: products, id: chair.id, values: chair.values };
    const page = renderToStaticMarkup(createElement(DocumentView, { site, pageId, entries, entry }));
    expect(page).toContain('>Chair</h1>');
    const pages = renderedPages(site, entries).filter((r) => r.entry);
    expect(pages.map((r) => [r.page.slug, r.page.title, r.page.seo?.title])).toEqual([
      ['products/chair', 'Chair', 'Chair'],
      ['products/table', 'Table', 'Table'],
      ['products/lamp', 'Lamp', 'Lamp'],
    ]);
    // The template itself is not a page of the published site.
    expect(renderedPages(site, entries).some((r) => r.page.id === pageId && !r.entry)).toBe(false);
  });

  it('one detail page per collection, never the home page; the collection cannot be removed', () => {
    const { store, pageId } = withDetail();
    const home = store.getState().doc.settings.homePageId;
    expect(store.dispatch('updatePage', { id: home, detail: { collection: 'products' } }).ok).toBe(false);
    const other = store.dispatch('createPage', {
      title: 'Other',
      slug: 'other',
      tree: { type: 'container' },
    });
    const otherId = other.ok ? (other.page as string) : '';
    expect(store.dispatch('updatePage', { id: otherId, detail: { collection: 'products' } }).ok).toBe(false);
    expect(store.dispatch('updatePage', { id: pageId, detail: null }).ok).toBe(false); // its binding needs it
  });

  it('links to an entry lead to its page; drafts and deleted entries are reported', () => {
    const { store } = withDetail();
    const site = store.getState().doc;
    const link = { kind: 'entry', collection: 'products', entryId: 'eaaaaaaaaaa' } as const;
    expect(linkHref(link, site, '', undefined, entries)).toBe('/products/chair/');
    expect(linkHref({ ...link, entryId: 'ezzzzzzzzzz' }, site, '', undefined, entries)).toBe('#');
    const root = site.pages[0]?.rootId as string;
    store.dispatch('insertTree', {
      parentId: root,
      index: 0,
      tree: { type: 'button', props: { label: 'Go', link, variant: 'primary' } },
    });
    const codes = (list: Record<string, Entry[]>) =>
      checkSite(store.getState().doc, registry, undefined, list).checks.map((c) => c.code);
    expect(codes(entries)).not.toContain('entry-link-missing');
    const draft = { products: entries.products.map((e, i) => (i ? e : { ...e, status: 'draft' as const })) };
    expect(codes(draft)).toContain('entry-link-draft');
    expect(codes({ products: [] })).toContain('entry-link-missing');
    // An entry whose page would take the address of a page of the site.
    store.dispatch('createPage', { title: 'Clash', slug: 'products/lamp', tree: { type: 'container' } });
    expect(codes(entries)).toContain('entry-slug-conflict');
  });

  it('a list on a detail page filters on the entry shown, without it', () => {
    const { store, root } = withDetail();
    const inserted = store.dispatch('insertNode', { parentId: root, index: 1, type: 'collection-list' });
    const list = inserted.ok ? (inserted.created?.[0] as string) : '';
    store.dispatch('setListCollection', { id: list, collection: 'products' });
    store.dispatch('updateNodeProps', { id: list, props: { filterField: 'kind', filterOp: 'sameAs' } });
    const site = store.getState().doc;
    const pageId = site.pages.find((p) => p.rootId === root)?.id as string;
    const lamp = entries.products[2] as Entry;
    const entry = { collection: products, id: lamp.id, values: lamp.values };
    const page = renderToStaticMarkup(createElement(DocumentView, { site, pageId, entries, entry }));
    // Lamp is shown (h1); the list holds the other seat only.
    expect(page.match(/<h3[^>]*>[^<]+/g)?.map((h) => h.replace(/.*>/, ''))).toEqual(['Chair']);
  });
});

describe('pagination and checks (CO-04, CO-10)', () => {
  it('paginates one list per ordinary page; the canvas shows its first page and the navigation', () => {
    const { store, list } = withList();
    expect(store.dispatch('updateNodeProps', { id: list, props: { limit: 2, paginate: true } }).ok).toBe(
      true,
    );
    const page = html(store.getState().doc, entries);
    expect(page.match(/<h3[^>]*>[^<]+/g)?.length).toBe(2);
    expect(page).toContain('<nav class="ns-pagination" aria-label="Pages">');
    expect(page).toContain('<a href="/page/2/">2</a>');
    expect(page).toContain('aria-current="page">1</a>');
    // A second paginated list on the same page is refused, as is one on a detail page.
    const root = store.getState().doc.pages[0]?.rootId as string;
    const second = store.dispatch('insertTree', {
      parentId: root,
      index: 0,
      tree: { type: 'collection-list', props: { paginate: true } },
    });
    expect(second.ok).toBe(false);
    const { store: detail, root: detailRoot } = withDetail();
    const onDetail = detail.dispatch('insertTree', {
      parentId: detailRoot,
      index: 0,
      tree: { type: 'collection-list', props: { paginate: true } },
    });
    expect(onDetail.ok).toBe(false);
  });

  it('reports bindings to a missing field and filters matching nothing', () => {
    const { store, list } = withList();
    const codes = () =>
      checkSite(store.getState().doc, registry, undefined, entries).checks.map((c) => c.code);
    expect(codes()).not.toContain('binding-field');
    const doc = store.getState().doc;
    const heading = doc.nodes[doc.nodes[list]?.children[0] as string]?.children[1] as string;
    store.dispatch('setBinding', { id: heading, prop: 'text', field: 'gone' });
    expect(codes()).toContain('binding-field');
    store.dispatch('updateNodeProps', { id: list, props: { filterField: 'name', filterValue: 'nothing' } });
    expect(codes()).toContain('list-filter-empty');
  });
});
