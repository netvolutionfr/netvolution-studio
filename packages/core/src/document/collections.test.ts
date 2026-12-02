import { describe, expect, it } from 'vitest';
import { createEditorStore } from '../editor/store.ts';
import { sampleDoc, testRegistry } from '../test-registry.ts';
import { type Collection, checkEntry } from './collections.ts';
import { loadSite } from './load.ts';
import type { Site } from './schema.ts';

const products: Collection = {
  id: 'products',
  name: 'Products',
  singular: 'Product',
  fields: [
    { id: 'name', label: 'Name', type: 'text', required: true, maxLength: 20 },
    { id: 'price', label: 'Price', type: 'number', min: 0, decimals: 2 },
    { id: 'available', label: 'Available', type: 'boolean' },
    { id: 'since', label: 'Since', type: 'date' },
    { id: 'size', label: 'Size', type: 'select', options: [{ value: 's', label: 'S' }] },
    { id: 'photo', label: 'Photo', type: 'image' },
    { id: 'text', label: 'Text', type: 'richText' },
    { id: 'category', label: 'Category', type: 'reference', collection: 'categories' },
  ],
};
const categories: Collection = { id: 'categories', name: 'Categories', singular: 'Category', fields: [] };
const site = {
  pages: [{ id: 'home' }],
  assets: {
    aimage0001: { kind: 'image' },
    afile00001: { kind: 'file' },
  },
} as unknown as Site;

describe('checkEntry', () => {
  it('accepts a valid entry and normalizes empty values to null', () => {
    const r = checkEntry(site, products, {
      slug: 'blue-chair',
      status: 'ready',
      values: {
        name: 'Chair',
        price: 12.5,
        available: true,
        since: '2026-02-28',
        size: 's',
        photo: 'aimage0001',
        text: [[{ text: 'Hi', bold: true }]],
        category: 'eabcdefghij',
      },
    });
    expect(r.ok && r.entry.values).toMatchObject({ name: 'Chair', price: 12.5, photo: 'aimage0001' });
    const empty = checkEntry(site, products, { slug: 'x', status: 'draft', values: { name: '' } });
    expect(empty.ok && empty.entry.values.name).toBeNull();
  });

  it('requires fields only to publish', () => {
    expect(checkEntry(site, products, { slug: 'a', status: 'draft', values: {} }).ok).toBe(true);
    const r = checkEntry(site, products, { slug: 'a', status: 'ready', values: {} });
    expect(!r.ok && r.errors.map((e) => [e.path, e.message.key])).toEqual([
      ['values.name', 'entries.required'],
    ]);
  });

  it('refuses wrong values, unknown fields and bad slugs', () => {
    const r = checkEntry(site, products, {
      slug: 'Not a slug',
      status: 'live',
      values: {
        name: 'x'.repeat(21),
        price: 1.234,
        since: '2026-02-30',
        size: 'xl',
        photo: 'afile00001',
        text: '<b>x</b>',
        category: '../x',
        extra: 1,
      },
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.fromEntries(r.errors.map((e) => [e.path, e.message.key]))).toEqual({
      slug: 'schema.slug',
      status: 'entries.status',
      'values.extra': 'entries.unknownField',
      'values.name': 'entries.maxLength',
      'values.price': 'entries.decimals',
      'values.since': 'entries.date',
      'values.size': 'entries.option',
      'values.photo': 'entries.image',
      'values.text': 'entries.type',
      'values.category': 'entries.reference',
    });
  });
});

describe('collections in the site', () => {
  const base = sampleDoc;

  it('loads valid collections', () => {
    expect(loadSite({ ...base(), collections: [products, categories] }, testRegistry).ok).toBe(true);
  });

  it('refuses duplicates and references to a missing collection', () => {
    const r = loadSite(
      { ...base(), collections: [{ ...products, fields: [...products.fields, products.fields[0]] }] },
      testRegistry,
    );
    expect(!r.ok && r.diagnostics.map((d) => d.message.key).sort()).toEqual([
      'diagnostics.duplicateField',
      'diagnostics.missingCollection',
    ]);
  });
});

describe('collection commands', () => {
  it('adds, replaces and removes collections, never one still referenced', () => {
    const s = createEditorStore(sampleDoc(), testRegistry);
    // A reference needs its collection first: the site is validated after every command.
    expect(s.dispatch('setCollection', { collection: products }).ok).toBe(false);
    expect(s.dispatch('setCollection', { collection: categories }).ok).toBe(true);
    expect(s.dispatch('setCollection', { collection: products }).ok).toBe(true);
    expect(s.dispatch('setCollection', { collection: { ...categories, name: 'Kinds' } }).ok).toBe(true);
    expect(s.getState().doc.collections?.map((c) => c.name)).toEqual(['Kinds', 'Products']);
    const used = s.dispatch('removeCollection', { id: 'categories' });
    expect(!used.ok && used.error.message.key).toBe('errors.collectionUsed');
    expect(s.dispatch('removeCollection', { id: 'products' }).ok).toBe(true);
    expect(s.dispatch('removeCollection', { id: 'categories' }).ok).toBe(true);
    expect(s.getState().doc.collections).toBeUndefined();
  });
});
