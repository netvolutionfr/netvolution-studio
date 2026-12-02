// Content collections demonstration (08-content-collections.md, CO-E2), fully reproducible: a catalog
// built through the Studio UI only (no code): a collection with its fields, entries with pictures (one
// left as a draft), a paginated list on the home page and a detail page bound to the fields; checked,
// exported with its static build, then served by a plain static server with the Studio stopped, and
// verified: pages of the list and of every ready entry, no draft, optimized pictures, metadata,
// sitemap, accessibility (axe), entries as content collections and as a database in the sources.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { createApi } from '../../apps/studio/dev-server/api.ts';
import { accessibility } from '../fidelity/compare.ts';
import { serve } from '../serve.ts';

const repo = join(import.meta.dirname, '../..');
const step = (s: string) => console.log(`→ ${s}`);
const fail = (message: string): never => {
  throw new Error(message);
};
const PRODUCTS = [
  {
    name: 'Transat',
    slug: 'transat',
    price: '120',
    photo: 'transat.jpg',
    about: 'Toile épaisse et bois d’acacia.',
  },
  {
    name: 'Table basse',
    slug: 'table-basse',
    price: '89,9',
    photo: 'table.jpg',
    about: 'Plateau en chêne huilé.',
  },
  {
    name: 'Chaise',
    slug: 'chaise',
    price: '45',
    photo: 'chaise.jpg',
    about: 'Empilable, pour l’intérieur et le jardin.',
  },
  { name: 'Banc', slug: 'banc', price: '210', photo: 'banc.jpg', about: 'Trois places, pieds en acier.' },
  {
    name: 'Parasol',
    slug: 'parasol',
    price: '75',
    photo: 'parasol.jpg',
    about: 'Toile anti-UV, mât inclinable.',
  },
];
const DRAFT = {
  name: 'Hamac',
  slug: 'hamac',
  price: '60',
  photo: 'transat.jpg',
  about: 'Pas encore en vente.',
};

step('Build du Studio');
execFileSync('npm', ['run', 'build', '-w', '@ns/studio'], { cwd: repo, stdio: 'pipe' });
const work = await mkdtemp(join(tmpdir(), 'ns-demo-catalog-'));
const api = createApi({ dataDir: join(work, 'data'), mediaDirs: [], exportsDir: join(work, 'exports') });
const app = await serve(join(repo, 'apps/studio/dist'), { middleware: api });
const browser = await chromium.launch();
// A French browser: the Studio opens in French (ADR-0024), the language of this scenario.
const page = await browser.newPage({ locale: 'fr-FR', viewport: { width: 1600, height: 1000 } });
page.on('dialog', (d) => void d.accept());
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
const canvas = page.frameLocator('iframe[title="Aperçu de la page"]');
const library = (name: string) => page.locator('.library').getByRole('button', { name, exact: true });
const inspector = page.locator('.inspector');
const fill = async (label: string, value: string) => {
  const input = page.getByLabel(label, { exact: true });
  await input.fill(value);
  await input.blur();
};
/** Waits until `read` gives `expected`, or fails with `what`. */
async function eventually<T>(read: () => Promise<T>, expected: T, what: string) {
  let last: T | undefined;
  for (let i = 0; i < 50; i++) {
    last = await read();
    if (last === expected) return;
    await page.waitForTimeout(100);
  }
  fail(`${what} : ${String(last)} au lieu de ${String(expected)}`);
}

/** Closed in `finally`, so a failed check never leaves the process running. */
let staticServer: { close: () => unknown } | undefined;
try {
  await mkdir(join(repo, 'test-results'), { recursive: true });
  step('Photos de démonstration (images générées)');
  const media = join(work, 'media');
  await mkdir(media, { recursive: true });
  const photos = [
    ['transat.jpg', '#0f766e', '#facc15'],
    ['table.jpg', '#7c2d12', '#fb923c'],
    ['chaise.jpg', '#1e3a8a', '#38bdf8'],
    ['banc.jpg', '#3f6212', '#a3e635'],
    ['parasol.jpg', '#9d174d', '#f9a8d4'],
  ] as const;
  for (const [file, from, to] of photos) {
    const data = await page.evaluate(
      ([a, b]) => {
        const c = document.createElement('canvas');
        c.width = 1200;
        c.height = 900;
        const g = c.getContext('2d') as CanvasRenderingContext2D;
        const grad = g.createLinearGradient(0, 0, 1200, 900);
        grad.addColorStop(0, a);
        grad.addColorStop(1, b);
        g.fillStyle = grad;
        g.fillRect(0, 0, 1200, 900);
        return c.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
      },
      [from, to] as const,
    );
    await writeFile(join(media, file), Buffer.from(data, 'base64'));
  }

  step('Projet « Mobilier Nord » depuis le modèle « Page vide »');
  await page.goto(`${app.url}/`);
  await page.getByLabel('Nom du projet').fill('Mobilier Nord');
  await page.getByLabel('Modèle').selectOption({ value: 'blank' });
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await page.locator('.pages').waitFor();
  await page.keyboard.press('Escape');
  await fill('URL canonique (https://exemple.fr)', 'https://mobilier-nord.example');
  await fill('Titre', 'Catalogue');
  await fill(
    'Meta description (≈ 160 caractères)',
    'Le mobilier de jardin de Mobilier Nord, fabriqué à Lille.',
  );

  step('Médiathèque : les photos et leur texte alternatif');
  const libraryButton = page.getByRole('button', { name: 'Médiathèque', exact: true });
  await libraryButton.click();
  const lib = page.getByRole('complementary', { name: 'Médiathèque' });
  await lib.locator('input[type="file"]').setInputFiles(photos.map(([f]) => join(media, f)));
  await page.waitForFunction((n) => document.querySelectorAll('.media-card').length === n, photos.length);
  for (const p of PRODUCTS) {
    const alt = lib
      .locator(`.media-card[aria-label="${p.photo}"]`)
      .getByLabel('Texte alternatif par défaut', { exact: true });
    await alt.fill(`${p.name} en situation`);
    await alt.blur();
  }
  await libraryButton.click();

  step('Collection « Produits » : nom, prix, photo, description');
  await page.getByRole('button', { name: 'Contenu' }).click();
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Nouvelle collection' }).first().click();
  await dialog.getByLabel('Nom', { exact: true }).fill('Produits');
  await dialog.getByLabel('Nom d’une fiche').fill('Produit');
  for (const [label, type] of [
    ['Nom', ''],
    ['Prix', 'Nombre'],
    ['Photo', 'Image'],
    ['Description', 'Texte long'],
  ]) {
    await dialog.getByRole('button', { name: 'Ajouter un champ' }).click();
    const row = dialog.locator('.collection-field').last();
    await row.getByLabel('Nom du champ').fill(label as string);
    if (type) await row.getByLabel('Type').selectOption({ label: type });
    if (label === 'Nom') await row.getByLabel('Obligatoire').check();
  }
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await dialog.waitFor({ state: 'hidden' });

  step(`Fiches : ${PRODUCTS.length} prêtes, 1 brouillon`);
  const form = page.locator('.content-form');
  for (const p of [...PRODUCTS, DRAFT]) {
    await page.getByRole('button', { name: 'Produit : nouvelle fiche' }).click();
    await form.getByLabel('Nom *').fill(p.name);
    await eventually(() => form.getByLabel('Slug').inputValue(), p.slug, `slug de ${p.name}`);
    await form.getByLabel('Prix').fill(p.price.replace(',', '.'));
    const photo = form.getByLabel('Photo');
    const value = await photo.evaluate(
      (s, f) => [...(s as HTMLSelectElement).options].find((o) => o.text === f)?.value ?? '',
      p.photo,
    );
    await photo.selectOption(value || fail(`photo ${p.photo} absente`));
    await form.getByLabel('Description').fill(p.about);
    if (p !== DRAFT) await form.getByLabel('Statut').selectOption('ready');
    await form.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByRole('cell', { name: p.name, exact: true }).waitFor({ timeout: 3000 });
  }
  await page.getByRole('button', { name: 'Contenu' }).click();
  await page.locator('.canvas-area').waitFor();

  step('Accueil : liste des produits par nom, 2 par page, paginée');
  await page.keyboard.press('Escape');
  await library('Titre').click();
  await inspector.getByLabel('Niveau', { exact: true }).selectOption({ label: 'H1' });
  await fill('Texte', 'Nos produits');
  await page.keyboard.press('Escape');
  await library('Titre').click();
  await fill('Texte', 'Mobilier de jardin');
  await page.keyboard.press('Escape');
  await library('Liste de fiches').click();
  await inspector.getByLabel('Collection', { exact: true }).selectOption({ label: 'Produits' });
  // The new card is selected: back to the list, from the tree.
  await page.locator('.tree-row', { hasText: 'Liste de fiches' }).first().click();
  await inspector.getByLabel('Trier par', { exact: true }).selectOption({ label: 'Nom' });
  await inspector.getByLabel('Ordre', { exact: true }).selectOption({ label: 'Croissant' });
  const limit = inspector.getByLabel('Nombre de fiches', { exact: true });
  await limit.fill('2');
  await limit.blur();
  await inspector.getByLabel('Paginer', { exact: true }).check();
  const list = canvas.locator('.ns-collection-list');
  await eventually(
    () =>
      list
        .locator('h3')
        .allTextContents()
        .then((t) => t.join('|')),
    'Banc|Chaise',
    'page 1 de la liste',
  );
  await eventually(
    () => canvas.locator('.ns-pagination a').count(),
    4,
    'navigation (3 pages et « Suivante »)',
  );

  step('Page de fiche « Produit » : titre, photo, prix et description liés aux champs');
  const pages = page.locator('.pages');
  await pages.getByRole('button', { name: 'Ajouter une page' }).click();
  await page.keyboard.press('Escape');
  await fill('Titre', 'Produit');
  await fill('Adresse (slug)', 'produits');
  await page.getByLabel('Page de fiche de la collection').selectOption({ label: 'Produits' });
  await page.getByLabel('Description pour les moteurs (champ)').selectOption({ label: 'Description' });
  await page.getByLabel('Image de partage (champ)').selectOption({ label: 'Photo' });
  const bind = async (component: string, label: string, field: string) => {
    await page.keyboard.press('Escape');
    await library(component).click();
    await inspector.getByLabel(`Lier « ${label} » à un champ`).selectOption({ label: field });
  };
  await bind('Titre', 'Texte', 'Nom');
  await inspector.getByLabel('Niveau', { exact: true }).selectOption({ label: 'H1' });
  await bind('Image', 'Image', 'Photo');
  await bind('Texte', 'Texte', 'Prix');
  await bind('Texte', 'Texte', 'Description');
  await eventually(() => canvas.locator('h1').first().textContent(), 'Transat', 'première fiche affichée');
  await page.getByLabel('Fiche affichée').selectOption({ label: 'Banc' });
  await eventually(() => canvas.locator('h1').first().textContent(), 'Banc', 'autre fiche affichée');

  step('Export : contrôles, ZIP du site statique');
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Télécharger le site (ZIP)…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Télécharger le site' });
  await exportDialog.getByText('Contrôles avant export').waitFor({ timeout: 5000 });
  const warnings = await exportDialog.locator('.checks li').allTextContents();
  if (await exportDialog.getByText(/erreur\(s\) bloquante/).count())
    fail(`erreurs bloquantes : ${warnings.join(' | ')}`);
  await exportDialog.getByRole('button', { name: 'Préparer le ZIP' }).click();
  const zipLink = exportDialog.getByRole('link', { name: 'Télécharger le ZIP' });
  await zipLink
    .waitFor({ timeout: 10 * 60_000 })
    .catch(async () => fail(`export : ${await exportDialog.textContent()}`));
  const zipName = /\/api\/exports\/(.+)\.zip$/.exec((await zipLink.getAttribute('href')) ?? '')?.[1];
  const staticDir = join(work, 'exports', zipName ?? fail('ZIP du site absent'));
  const sourcesDir = staticDir.replace(/-static$/, '');

  step('Sources : collections de contenu et base sans brouillon');
  const json = JSON.parse(await readFile(join(sourcesDir, 'src/content/produits.json'), 'utf8')) as {
    slug: string;
  }[];
  if (
    json
      .map((e) => e.slug)
      .sort()
      .join() !==
    PRODUCTS.map((p) => p.slug)
      .sort()
      .join()
  )
    fail(`src/content/produits.json : ${json.map((e) => e.slug)}`);
  const db = new DatabaseSync(join(sourcesDir, 'data/content.sqlite'), { readOnly: true });
  const rows = db.prepare('SELECT _status, count(*) AS n FROM "c_produits" GROUP BY _status').all();
  db.close();
  if (JSON.stringify(rows) !== JSON.stringify([{ _status: 'ready', n: PRODUCTS.length }]))
    fail(`data/content.sqlite : ${JSON.stringify(rows)}`);

  step('Arrêt du Studio, puis le site statique servi par un serveur HTTP quelconque');
  app.server.close();
  const site = await serve(staticDir);
  staticServer = site.server;
  const visitor = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors: string[] = [];
  visitor.on('pageerror', (e) => pageErrors.push(e.message));
  const sorted = [...PRODUCTS].sort((a, b) => a.name.localeCompare(b.name));
  const table: string[] = [];
  const visit = async (path: string, expectH: string[]) => {
    const res = await visitor.goto(`${site.url}${path}`);
    const headings = await visitor.locator('h1, h3').allTextContents();
    const canonical = await visitor.locator('link[rel="canonical"]').getAttribute('href');
    const webp = await visitor.locator('img[srcset*=".webp"]').count();
    const scripts = await visitor.locator('script').count();
    // After counting the page's scripts: axe adds its own.
    const a11y = await accessibility(visitor);
    if (res?.status() !== 200) fail(`${path} : statut ${res?.status()}`);
    if (
      [...expectH, ...(path.startsWith('/produits/') ? [] : ['Nos produits'])].some(
        (h) => !headings.includes(h),
      )
    )
      fail(`${path} : titres ${headings.join(', ')}`);
    if (a11y.length) fail(`${path} : violations axe ${JSON.stringify(a11y)}`);
    if (canonical !== `https://mobilier-nord.example${path}`) fail(`${path} : canonical ${canonical}`);
    if (scripts) fail(`${path} : ${scripts} script(s)`);
    table.push(`| \`${path}\` | ${await visitor.title()} | ${webp} | ${scripts} | aucune |`);
  };
  for (let i = 0; i < 3; i++)
    await visit(
      i ? `/page/${i + 1}/` : '/',
      sorted.slice(i * 2, i * 2 + 2).map((p) => p.name),
    );
  // Previous and next follow the pages; the current one is announced.
  await visitor.goto(`${site.url}/`);
  await visitor.getByRole('link', { name: 'Suivante' }).click();
  await visitor.waitForURL(`${site.url}/page/2/`);
  if ((await visitor.locator('.ns-pagination [aria-current="page"]').textContent()) !== '2')
    fail('page courante');
  // Lazy pictures loaded before the full-page capture.
  await visitor.evaluate(() =>
    Promise.all(
      [...document.images].map((i) => {
        i.loading = 'eager';
        return i.decode().catch(() => {});
      }),
    ),
  );
  await visitor.screenshot({ path: join(repo, 'test-results/demo-catalog-list.png'), fullPage: true });
  for (const p of PRODUCTS) {
    await visit(`/produits/${p.slug}/`, [p.name]);
    const description = await visitor.locator('meta[name="description"]').getAttribute('content');
    const image = await visitor.locator('meta[property="og:image"]').getAttribute('content');
    if (description !== p.about || !image?.startsWith('https://mobilier-nord.example/'))
      fail(`${p.slug} : description ${description}, image ${image}`);
    if (!(await visitor.getByText(p.price, { exact: true }).isVisible())) fail(`${p.slug} : prix ${p.price}`);
  }
  await visitor.screenshot({ path: join(repo, 'test-results/demo-catalog-entry.png'), fullPage: true });
  if ((await visitor.goto(`${site.url}/produits/${DRAFT.slug}/`))?.status() !== 404) fail('brouillon publié');
  const sitemap = await readFile(join(staticDir, 'sitemap.xml'), 'utf8');
  const urls = sitemap.match(/<loc>/g)?.length ?? 0;
  if (urls !== 3 + PRODUCTS.length || sitemap.includes(DRAFT.slug)) fail(`sitemap : ${urls} URL`);
  site.server.close();
  if (pageErrors.length || errors.length)
    fail(`erreurs JavaScript : ${[...pageErrors, ...errors].join(' | ')}`);

  const report = [
    `# Démonstration des collections de contenu — ${new Date().toISOString()}`,
    '',
    'Catalogue « Mobilier Nord », construit uniquement dans l’interface du Studio depuis « Page vide » : une collection',
    `« Produits » (nom, prix, photo, description), ${PRODUCTS.length} fiches prêtes et 1 brouillon, une liste paginée`,
    '(2 par page) sur l’accueil, une page de fiche liée aux champs, avec sa description et son image de partage.',
    '',
    `- Contrôles : 0 erreur, ${warnings.length} avertissement(s)${warnings.length ? ` (${warnings.join(' ; ')})` : ''}.`,
    `- Sources : \`src/content/produits.json\` et \`data/content.sqlite\` avec les ${PRODUCTS.length} fiches prêtes, sans le brouillon.`,
    '- Studio arrêté, site statique servi par un serveur HTTP de test (aucun service Netvolution).',
    `- Navigation de la liste (« Suivante », page courante annoncée) ; brouillon introuvable (404) ; \`sitemap.xml\` (${urls} URL).`,
    '',
    '| Page | Titre | Images avec `srcset` WebP | `<script>` | Violations a11y graves (axe) |',
    '|---|---|---|---|---|',
    ...table,
    '',
    'Captures : `test-results/demo-catalog-list.png`, `demo-catalog-entry.png`.',
    '',
  ].join('\n');
  await writeFile(join(repo, 'test-results/demo-catalog-report.md'), report);
  console.log(`\n${report}\nDémonstration réussie.`);
} catch (e) {
  await page.screenshot({ path: join(repo, 'test-results/demo-catalog-failure.png') }).catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  app.server.close();
  staticServer?.close();
  await rm(work, { recursive: true, force: true });
}
