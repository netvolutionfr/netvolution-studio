// Builds an exported site with content collections (CO-09) outside the repository and prints what
// matters: the pages built for the entries, the paginated list, a detail page. Usage:
// node tests/content/build.ts [workdir]
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registry } from '@ns/components/definitions';
import { createEditorStore, type Entry, loadSite, tm } from '@ns/core';
import { exportProject } from '../../packages/export-astro/src/write.ts';

const repo = join(import.meta.dirname, '../..');
const MEDIA = join(repo, 'fixtures/media');

/** A catalog: products with a picture, a price and a kind; a paginated list and a detail page. */
export async function catalog() {
  const raw = JSON.parse(await readFile(join(repo, 'fixtures/composition.json'), 'utf8'));
  const loaded = loadSite(raw, registry);
  if (!loaded.ok) throw new Error('fixture');
  const store = createEditorStore(
    {
      ...loaded.doc,
      settings: { ...loaded.doc.settings, lang: 'fr', siteUrl: 'https://example.com' },
      collections: [
        {
          id: 'products',
          name: 'Produits',
          singular: 'Produit',
          fields: [
            { id: 'name', label: 'Nom', type: 'text', required: true },
            { id: 'price', label: 'Prix', type: 'number', decimals: 2 },
            { id: 'photo', label: 'Photo', type: 'image' },
            {
              id: 'kind',
              label: 'Genre',
              type: 'select',
              options: [
                { value: 'seat', label: 'Assise' },
                { value: 'table', label: 'Table' },
              ],
            },
            { id: 'about', label: 'Description', type: 'richText' },
          ],
        },
      ],
    },
    registry,
  );
  const ok = (r: { ok: boolean; error?: { message: Parameters<typeof tm>[0] } }, what: string) => {
    if (!r.ok) throw new Error(`${what}: ${r.error ? tm(r.error.message) : ''}`);
    return r;
  };
  const doc0 = store.getState().doc;
  const home = doc0.pages.find((p) => p.id === doc0.settings.homePageId);
  const list = ok(
    store.dispatch('insertNode', { parentId: home?.rootId ?? '', index: 0, type: 'collection-list' }),
    'list',
  ) as {
    created?: string[];
  };
  const listId = list.created?.[0] as string;
  ok(store.dispatch('setListCollection', { id: listId, collection: 'products' }), 'collection');
  ok(
    store.dispatch('updateNodeProps', {
      id: listId,
      props: { sortBy: 'name', sortDir: 'asc', limit: 2, paginate: true },
    }),
    'paginate',
  );
  const page = ok(
    store.dispatch('createPage', { title: 'Produit', slug: 'produits', tree: { type: 'container' } }),
    'page',
  ) as {
    page?: string;
  };
  ok(store.dispatch('updatePage', { id: page.page as string, detail: { collection: 'products' } }), 'detail');
  const root = store.getState().doc.pages.find((p) => p.id === page.page)?.rootId as string;
  ok(
    store.dispatch('insertTree', {
      parentId: root,
      index: 0,
      tree: {
        type: 'container',
        children: [
          { type: 'heading', props: { level: 1, text: 'Nom' }, bindings: { text: { field: 'name' } } },
          { type: 'image', bindings: { assetId: { field: 'photo' } } },
          {
            type: 'text',
            props: { content: [[{ text: 'Description' }]] },
            bindings: { content: { field: 'about' } },
          },
          {
            type: 'text',
            props: { content: [[{ text: 'Prix' }]] },
            bindings: { content: { field: 'price' } },
          },
        ],
      },
    }),
    'detail tree',
  );
  const entry = (n: number, name: string, price: number | null, kind: string): Entry => ({
    id: `e${String(n).padStart(10, '0')}`,
    slug: name.toLowerCase().replaceAll(' ', '-'),
    status: 'ready',
    values: {
      name,
      price,
      photo: 'afixture001',
      kind,
      about: [[{ text: `${name}, ` }, { text: 'accueil', link: { kind: 'page', pageId: home?.id ?? '' } }]],
    },
    createdAt: `2026-01-0${n}T00:00:00Z`,
    updatedAt: `2026-01-0${n}T00:00:00Z`,
    hasPrevious: false,
  });
  const entries = {
    products: [
      entry(1, 'Transat', 120, 'seat'),
      entry(2, 'Table basse', 89.9, 'table'),
      entry(3, 'Chaise', 45, 'seat'),
      entry(4, 'Banc', null, 'seat'),
      entry(5, 'Tabouret', 30, 'seat'),
    ],
  };
  return { doc: store.getState().doc, entries };
}

if (import.meta.main) {
  const { doc, entries } = await catalog();
  const dir = process.argv[2] ?? join(await mkdtemp(join(tmpdir(), 'ns-content-')), 'site');
  await exportProject(doc, registry, dir, { mediaDirs: [MEDIA], entries });
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' });
  execFileSync(join(dir, 'node_modules/.bin/astro'), ['build'], { cwd: dir, stdio: 'inherit' });
  console.log(dir);
}
