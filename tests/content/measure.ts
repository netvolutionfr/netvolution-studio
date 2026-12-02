// Build time of a site with many entries (CO-E2): the catalog fixture with N products (500 by default),
// each with its own picture, exported then built with Astro outside the repository; the report goes to
// test-results/content-build-report.md. Usage: node tests/content/measure.ts [N]
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism, cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { registry } from '@ns/components/definitions';
import type { Entry } from '@ns/core';
import sharp from 'sharp';
import { exportProject } from '../../packages/export-astro/src/write.ts';
import { fixture, MEDIA } from './build.ts';

const repo = join(import.meta.dirname, '../..');
const count = Number(process.argv[2] ?? 500);
const work = await mkdtemp(join(tmpdir(), 'ns-measure-'));
const media = join(work, 'media');
await mkdir(media);
const { doc, entries } = await fixture('catalog');
const categories = entries.categories ?? [];
const products: Entry[] = [];
for (let i = 0; i < count; i++) {
  const id = `a${String(i).padStart(10, '0')}`;
  const file = `${id}.jpg`;
  // A distinct 1200×900 picture each: no two share an optimization.
  await sharp({
    create: { width: 1200, height: 900, channels: 3, background: { r: i % 256, g: (i * 7) % 256, b: 128 } },
  })
    .jpeg()
    .toFile(join(media, file));
  doc.assets[id] = {
    id,
    kind: 'image',
    file,
    mime: 'image/jpeg',
    width: 1200,
    height: 900,
    alt: `Produit ${i + 1}`,
  };
  products.push({
    id: `e${String(i).padStart(10, '0')}`,
    slug: `produit-${i + 1}`,
    status: 'ready',
    values: {
      name: `Produit ${i + 1}`,
      price: 10 + (i % 90),
      photo: id,
      category: categories[i % categories.length]?.id ?? null,
      about: [[{ text: `Description du produit ${i + 1}.` }]],
    },
    createdAt: '2026-01-01T09:00:00.000Z',
    updatedAt: '2026-01-01T09:00:00.000Z',
    hasPrevious: false,
  });
}
const site = join(work, 'site');
const time = (f: () => unknown) => {
  const start = performance.now();
  f();
  return (performance.now() - start) / 1000;
};
const start = performance.now();
await exportProject(doc, registry, site, { mediaDirs: [MEDIA, media], entries: { categories, products } });
const exported = (performance.now() - start) / 1000;
execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: site, stdio: 'pipe' });
const astro = join(site, 'node_modules/.bin/astro');
const cold = time(() => execFileSync(astro, ['build'], { cwd: site, stdio: 'pipe' }));
// Second build: Astro reuses its optimized pictures (node_modules/.astro).
const warm = time(() => execFileSync(astro, ['build'], { cwd: site, stdio: 'pipe' }));
const dist = join(site, 'dist');
const files = (await readdir(dist, { recursive: true })) as string[];
const pages = files.filter((f) => f.endsWith('index.html')).length;
let bytes = 0;
for (const f of files) {
  const s = await stat(join(dist, f));
  if (s.isFile()) bytes += s.size;
}
const report = [
  `# Build d’un site de ${count} fiches avec images — ${new Date().toISOString()}`,
  '',
  `Machine : ${cpus()[0]?.model ?? '?'}, ${availableParallelism()} cœurs, Node ${process.version}.`,
  `Fixture \`catalog\` : ${count} produits, chacun avec sa photo JPEG 1200×900, liste paginée (2 par page), pages de fiche.`,
  '',
  '| Étape | Durée |',
  '|---|---|',
  `| Export (sources et médias) | ${exported.toFixed(1)} s |`,
  `| \`astro build\` à froid (images optimisées) | ${cold.toFixed(1)} s |`,
  `| \`astro build\` suivant (images en cache) | ${warm.toFixed(1)} s |`,
  '',
  'Photos générées, d’une seule couleur : de vraies photos coûtent davantage à optimiser au premier build.',
  '',
  `Résultat : ${pages} pages, ${files.filter((f) => f.endsWith('.webp')).length} fichiers WebP, ${(bytes / 1e6).toFixed(1)} Mo.`,
  '',
].join('\n');
await mkdir(join(repo, 'test-results'), { recursive: true });
await writeFile(join(repo, 'test-results/content-build-report.md'), report);
console.log(report);
await rm(work, { recursive: true, force: true });
