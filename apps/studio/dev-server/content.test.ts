import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Collection } from '@ns/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from './api.ts';

const repo = join(import.meta.dirname, '../../..');
const H = { 'x-ns-request': '1', 'content-type': 'application/json' };
let base = '';
let dir = '';
let close = () => {};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ns-content-'));
  const api = createApi({ dataDir: join(dir, 'data'), exportsDir: join(dir, 'exports') });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  close = () => server.close();
});
afterAll(async () => {
  close();
  await rm(dir, { recursive: true });
});

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { ...H, ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return {
    status: res.status,
    etag: res.headers.get('etag') ?? '', // biome-ignore lint/suspicious/noExplicitAny: responses of several shapes, checked by the assertions
    body: (await res.json()) as any,
  };
};

const categories: Collection = {
  id: 'categories',
  name: 'Categories',
  singular: 'Category',
  fields: [{ id: 'title', label: 'Title', type: 'text', required: true }],
};
const products: Collection = {
  id: 'products',
  name: 'Products',
  singular: 'Product',
  fields: [
    { id: 'title', label: 'Title', type: 'text', required: true },
    { id: 'price', label: 'Price', type: 'number', min: 0 },
    { id: 'category', label: 'Category', type: 'reference', collection: 'categories' },
  ],
};

/** A project whose site has the collections given; returns its id and a function to save the site. */
async function project(collections: Collection[]) {
  const blank = JSON.parse(await readFile(join(repo, 'fixtures/blank.json'), 'utf8'));
  const { body: created } = await call('POST', '/api/projects', blank);
  const id = created.id as string;
  let { body: site, etag } = await call('GET', `/api/projects/${id}`);
  const save = async (next: Collection[]) => {
    const res = await call(
      'PUT',
      `/api/projects/${id}`,
      { ...site, collections: next },
      { 'if-match': etag },
    );
    if (res.status === 200) {
      etag = res.etag;
      site = { ...site, collections: next };
    }
    return res;
  };
  expect((await save(collections)).status).toBe(200);
  return { id, save };
}
const entries = (id: string, c: string) => `/api/projects/${id}/collections/${c}/entries`;

describe('content collections', () => {
  it('creates, lists, updates, restores and deletes entries', async () => {
    const { id } = await project([categories, products]);
    const cat = await call('POST', entries(id, 'categories'), {
      slug: 'chairs',
      status: 'ready',
      values: { title: 'Chairs' },
    });
    expect(cat.status).toBe(201);
    expect(cat.body.id).toMatch(/^e[a-z0-9]{10}$/);

    const input = {
      slug: 'blue-chair',
      status: 'ready',
      values: { title: 'Blue chair', price: 120, category: cat.body.id },
    };
    const product = await call('POST', entries(id, 'products'), input);
    expect(product.body).toMatchObject({ slug: 'blue-chair', hasPrevious: false, values: input.values });

    // Same slug, invalid values, reference to a missing entry.
    expect((await call('POST', entries(id, 'products'), input)).status).toBe(409);
    const invalid = await call('POST', entries(id, 'products'), {
      slug: 'x',
      status: 'ready',
      values: { price: -1 },
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.diagnostics.map((e: { path: string }) => e.path)).toEqual([
      'values.title',
      'values.price',
    ]);
    const dangling = await call('POST', entries(id, 'products'), {
      slug: 'y',
      status: 'draft',
      values: { category: 'e0000000000' },
    });
    expect([dangling.status, dangling.body.error.key]).toEqual([422, 'server.referenceMissing']);

    const pid = product.body.id;
    const updated = await call('PUT', `${entries(id, 'products')}/${pid}`, {
      ...input,
      values: { ...input.values, price: 99 },
    });
    expect(updated.body).toMatchObject({ hasPrevious: true, values: { price: 99 } });
    const restored = await call('POST', `${entries(id, 'products')}/${pid}/restore`);
    expect(restored.body.values.price).toBe(120);
    // Restoring again gives the change back.
    expect((await call('POST', `${entries(id, 'products')}/${pid}/restore`)).body.values.price).toBe(99);

    // A category used by a product cannot be deleted.
    const used = await call('DELETE', `${entries(id, 'categories')}/${cat.body.id}`);
    expect([used.status, used.body.error.key]).toEqual([409, 'server.entryUsed']);
    expect((await call('DELETE', `${entries(id, 'products')}/${pid}`)).status).toBe(200);
    expect((await call('DELETE', `${entries(id, 'categories')}/${cat.body.id}`)).status).toBe(200);
    expect((await call('GET', entries(id, 'products'))).body).toEqual([]);
    expect((await call('GET', entries(id, 'nope'))).status).toBe(404);
    expect((await call('GET', `${entries(id, 'products')}/../x`)).status).toBe(404);
  });

  it('refuses a type change and keeps the data of a removed field', async () => {
    const twoFields = { ...products, fields: products.fields.slice(0, 2) };
    const { id, save } = await project([twoFields]);
    await call('POST', entries(id, 'products'), {
      slug: 'a',
      status: 'draft',
      values: { title: 'A', price: 5 },
    });

    const changed = await save([
      {
        ...products,
        fields: [products.fields[0], { id: 'price', label: 'Price', type: 'text' }],
      } as Collection,
    ]);
    expect([changed.status, changed.body.error.key]).toEqual([409, 'server.fieldType']);
    expect((await call('GET', `/api/projects/${id}`)).body.collections[0].fields[1].type).toBe('number');

    expect((await save([{ ...products, fields: [products.fields[0]] } as Collection])).status).toBe(200);
    const [entry] = (await call('GET', entries(id, 'products'))).body;
    expect(entry.values).toEqual({ title: 'A' });
    // Duplicating closes the database: its journal is merged and the copy is complete.
    const { body: copy } = await call('POST', `/api/projects/${id}/duplicate`);
    const db = new DatabaseSync(join(dir, 'data/projects', copy.id, 'content.sqlite'), { readOnly: true });
    const row = db.prepare('SELECT * FROM "c_products"').get() as Record<string, unknown>;
    db.close();
    expect(Object.entries(row).find(([k]) => k.startsWith('_removed_price_'))?.[1]).toBe(5);

    // Removing the collection renames its table; adding it back starts empty.
    expect((await save([])).status).toBe(200);
    expect((await save([twoFields])).status).toBe(200);
    expect((await call('GET', entries(id, 'products'))).body).toEqual([]);
  });

  it('exports the ready entries as content collections and as a database without drafts', async () => {
    const { id } = await project([categories]);
    const ready = await call('POST', entries(id, 'categories'), {
      slug: 'chairs',
      status: 'ready',
      values: { title: 'Chairs' },
    });
    await call('PUT', `${entries(id, 'categories')}/${ready.body.id}`, {
      slug: 'chairs',
      status: 'ready',
      values: { title: 'Seats' },
    });
    await call('POST', entries(id, 'categories'), {
      slug: 'draft',
      status: 'draft',
      values: { title: 'Draft' },
    });
    const { body: site } = await call('GET', `/api/projects/${id}`);
    const exported = await call('POST', `/api/projects/${id}/export`, { site });
    expect(exported.status).toBe(201);
    const json = JSON.parse(await readFile(join(exported.body.path, 'src/content/categories.json'), 'utf8'));
    expect(json.map((e: { slug: string }) => e.slug)).toEqual(['chairs']);
    const db = new DatabaseSync(join(exported.body.path, 'data/content.sqlite'), { readOnly: true });
    try {
      const rows = db.prepare('SELECT * FROM "c_categories"').all() as Record<string, unknown>[];
      expect(rows.map((r) => [r._slug, r._status, r._previous, r.title])).toEqual([
        ['chairs', 'ready', null, 'Seats'],
      ]);
    } finally {
      db.close();
    }
  });

  it('carries the entries in the project archive', async () => {
    const { id } = await project([categories, products]);
    const cat = await call('POST', entries(id, 'categories'), {
      slug: 'chairs',
      status: 'ready',
      values: { title: 'Chairs' },
    });
    await call('POST', entries(id, 'products'), {
      slug: 'one',
      status: 'draft',
      values: { title: 'One', category: cat.body.id },
    });
    const archive = (await call('GET', `/api/projects/${id}/archive`)).body;
    expect(Object.keys(archive.entries)).toEqual(['categories', 'products']);

    archive.entries.products.push({ id: 'bad', slug: 'Bad Slug', status: 'draft', values: {} });
    const imported = await call('POST', '/api/projects/import', archive);
    expect(imported.body.skippedEntries).toBe(1);
    const list = (await call('GET', entries(imported.body.id, 'products'))).body;
    expect(
      list.map((e: { slug: string; values: { category: string } }) => [e.slug, e.values.category]),
    ).toEqual([['one', cat.body.id]]);
  });
});
