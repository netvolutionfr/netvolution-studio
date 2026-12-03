import { describe, expect, it } from 'vitest';
import { loadSite } from '../document/load.ts';
import type { DocNode, EditorRight, Site } from '../document/schema.ts';
import { sampleDoc, testRegistry } from '../test-registry.ts';
import { createEditorStore } from './store.ts';

const node = (id: string, type: string, children: string[] = [], extra: Partial<DocNode> = {}): DocNode => ({
  id,
  type,
  props: type === 'label' ? { text: id } : {},
  style: {},
  children,
  ...extra,
});

/**
 * Home page: an editable label (at most 20 characters, required), a read-only label, and a team list
 * repeatable between 1 and 3 cards. A second page is a page template. Delivered in Editor mode.
 */
function delivered(rights: EditorRight[] = [], mode: 'editor' | 'designer' = 'editor') {
  const base = sampleDoc();
  const site: Site = {
    ...base,
    pages: [
      ...base.pages,
      { id: 'modele', title: 'Modèle', slug: 'modele', rootId: 'ntpl00001', publish: false, template: true },
    ],
    nodes: {
      nroot0001: { ...(base.nodes.nroot0001 as DocNode), children: ['nlabel001', 'nlocked01', 'nteam0001'] },
      nlabel001: {
        ...(base.nodes.nlabel001 as DocNode),
        editable: { content: true, constraints: { text: { maxLength: 20, required: true } } },
      },
      nlocked01: node('nlocked01', 'label'),
      nteam0001: node('nteam0001', 'box', ['ncard0001'], { editable: { repeat: { min: 1, max: 3 } } }),
      ncard0001: node('ncard0001', 'box', ['nname0001']),
      nname0001: node('nname0001', 'label', [], { editable: { content: true } }),
      ntpl00001: node('ntpl00001', 'box', ['ntitle001']),
      ntitle001: node('ntitle001', 'label', [], { editable: { content: true } }),
    },
    editor: { mode, rights },
  };
  expect(loadSite(site, testRegistry).ok).toBe(true);
  return createEditorStore(site, testRegistry);
}

/** The command is refused with this message, and the document is unchanged. */
function refused(s: ReturnType<typeof delivered>, run: () => { ok: boolean }, key: string) {
  const before = s.getState().doc;
  expect(run().ok).toBe(false);
  expect(s.getState().lastError?.message.key).toBe(key);
  expect(s.getState().doc).toBe(before);
}

describe('Editor mode (ADR-0031, EM-06)', () => {
  it('changes the content of the marked nodes, within their constraints', () => {
    const s = delivered();
    expect(s.dispatch('updateNodeProps', { id: 'nlabel001', props: { text: 'Bonjour' } }).ok).toBe(true);
    refused(
      s,
      () => s.dispatch('updateNodeProps', { id: 'nlabel001', props: { text: '   ' } }),
      'editorMode.required',
    );
    refused(
      s,
      () => s.dispatch('updateNodeProps', { id: 'nlabel001', props: { text: 'x'.repeat(21) } }),
      'editorMode.maxLength',
    );
    refused(
      s,
      () => s.dispatch('updateNodeProps', { id: 'nlocked01', props: { text: 'Non' } }),
      'editorMode.notEditable',
    );
  });

  it('refuses design: styles, names, tokens, custom CSS, layouts, site settings', () => {
    const s = delivered();
    const px = { value: 12, unit: 'px' as const };
    refused(
      s,
      () => s.dispatch('updateNodeStyle', { id: 'nlabel001', breakpoint: 'base', set: { fontSize: px } }),
      'editorMode.design',
    );
    refused(s, () => s.dispatch('renameNode', { id: 'nlabel001', name: 'Titre' }), 'editorMode.design');
    refused(
      s,
      () =>
        s.dispatch('setToken', { kind: 'colors', id: 'brand', value: { label: 'Marque', value: '#ff0000' } }),
      'editorMode.design',
    );
    refused(s, () => s.dispatch('setProjectCss', { css: '.x { color: red; }' }), 'editorMode.design');
    refused(
      s,
      () => s.dispatch('createLayout', { role: 'header', name: 'En-tête', tree: { type: 'box' } }),
      'editorMode.design',
    );
    refused(s, () => s.dispatch('updateSite', { name: 'Autre' }), 'editorMode.design');
  });

  it('adds, reorders and removes items of a repeatable container only, by copying one of them', () => {
    const s = delivered();
    expect(s.dispatch('duplicateNode', { id: 'ncard0001' }).ok).toBe(true);
    const copy = s.getState().selection as string;
    const name = s.getState().doc.nodes[copy]?.children[0] as string;
    expect(s.dispatch('updateNodeProps', { id: name, props: { text: 'Camille' } }).ok).toBe(true);
    expect(s.dispatch('moveNode', { id: copy, parentId: 'nteam0001', index: 0 }).ok).toBe(true);
    expect(s.dispatch('duplicateNode', { id: copy }).ok).toBe(true);
    refused(s, () => s.dispatch('duplicateNode', { id: copy }), 'editorMode.repeatCount');
    refused(
      s,
      () => s.dispatch('insertNode', { parentId: 'nroot0001', index: 0, type: 'label' }),
      'editorMode.structure',
    );
    expect(s.dispatch('removeNode', { id: copy }).ok).toBe(true);
    expect(s.dispatch('removeNode', { id: 'ncard0001' }).ok).toBe(true);
    const last = s.getState().doc.nodes.nteam0001?.children[0] as string;
    refused(s, () => s.dispatch('removeNode', { id: last }), 'editorMode.repeatCount');
  });

  it('refuses new items that are not copies, moves out of the container and read-only deletions', () => {
    const s = delivered();
    refused(
      s,
      () => s.dispatch('insertNode', { parentId: 'nteam0001', index: 1, type: 'box' }),
      'editorMode.repeatModel',
    );
    refused(
      s,
      () => s.dispatch('moveNode', { id: 'nlabel001', parentId: 'nteam0001', index: 0 }),
      'editorMode.structure',
    );
    refused(
      s,
      () => s.dispatch('moveNode', { id: 'ncard0001', parentId: 'nroot0001', index: 0 }),
      'editorMode.structure',
    );
    refused(s, () => s.dispatch('removeNode', { id: 'nlocked01' }), 'editorMode.structure');
    refused(s, () => s.dispatch('duplicateNode', { id: 'nname0001' }), 'editorMode.structure');
  });

  it('pages: title and SEO always; creating and deleting with the rights the designer gave', () => {
    const s = delivered();
    expect(
      s.dispatch('updatePage', { id: 'home', title: 'Bienvenue', seo: { description: 'Un site' } }).ok,
    ).toBe(true);
    refused(s, () => s.dispatch('updatePage', { id: 'modele', slug: 'autre' }), 'editorMode.design');
    refused(s, () => s.dispatch('updatePage', { id: 'modele', publish: true }), 'editorMode.pagesDelete');
    refused(s, () => s.dispatch('duplicatePage', { id: 'modele' }), 'editorMode.pagesCreate');
    refused(s, () => s.dispatch('movePage', { id: 'modele', index: 0 }), 'editorMode.design');

    const r = delivered(['pages.create', 'pages.delete']);
    expect(r.dispatch('duplicatePage', { id: 'modele' }).ok).toBe(true);
    const page = r.getState().doc.pages.at(-1);
    expect(page?.template).toBeUndefined();
    refused(r, () => r.dispatch('duplicatePage', { id: 'home' }), 'editorMode.pageTemplate');
    expect(r.dispatch('removePage', { id: page?.id as string }).ok).toBe(true);
    refused(r, () => r.dispatch('removePage', { id: 'modele' }), 'editorMode.pagesDelete');
  });

  it('menus only with their right, and never creating one', () => {
    const menu = { id: 'principal', name: 'Principal', items: [] };
    const d = delivered();
    refused(d, () => d.dispatch('setMenu', { menu }), 'editorMode.menus');
    const s = delivered(['menus.edit']);
    refused(s, () => s.dispatch('setMenu', { menu }), 'editorMode.design');
    // The entries of an existing menu: with the right.
    const site = s.getState().doc;
    s.load({ ...site, menus: [menu] });
    const item = { id: 'accueil', label: 'Accueil', link: { kind: 'page' as const, pageId: 'home' } };
    expect(s.dispatch('setMenu', { menu: { ...menu, items: [item] } }).ok).toBe(true);
    refused(
      s,
      () => s.dispatch('setMenu', { menu: { ...menu, name: 'Autre', items: [item] } }),
      'editorMode.design',
    );
  });

  it('a batch with one refused command is refused whole, whoever sends it', () => {
    const s = delivered();
    const before = s.getState().doc;
    const r = s.applyBatch(
      [
        { name: 'updateNodeProps', params: { id: 'nlabel001', props: { text: 'Oui' } } },
        { name: 'updateNodeProps', params: { id: 'nlocked01', props: { text: 'Non' } } },
      ],
      'IA',
      'ai',
    );
    expect(r.ok).toBe(false);
    expect(s.getState().doc).toBe(before);
  });

  it('reusable components: only the parameters of a marked instance, never the definition', () => {
    const s = createEditorStore(sampleDoc(), testRegistry);
    s.dispatch('insertTree', {
      parentId: 'nroot0001',
      index: 1,
      tree: {
        type: 'box',
        children: [
          { type: 'label', props: { text: 'Titre' } },
          { type: 'label', props: { text: 'Fixe' } },
        ],
      },
    });
    const card = s.getState().selection as string;
    s.dispatch('createSymbol', { nodeId: card, name: 'Carte', category: 'features', description: '' });
    const doc = s.getState().doc;
    const sym = doc.symbols?.[0];
    const param = sym?.params[0];
    const marked: Site = {
      ...doc,
      symbols: doc.symbols?.map((x) => ({ ...x, params: x.params.slice(0, 1) })),
      nodes: { ...doc.nodes, [card]: { ...(doc.nodes[card] as DocNode), editable: { content: true } } },
      editor: { mode: 'editor' },
    };
    s.load(marked);
    expect(s.dispatch('setOverride', { id: card, paramId: param?.id as string, value: 'Conseil' }).ok).toBe(
      true,
    );
    const fixed = s.getState().doc.nodes[card]?.children[1] as string;
    refused(
      s,
      () => s.dispatch('updateNodeProps', { id: fixed, props: { text: 'Non' } }),
      'editorMode.notEditable',
    );
    const defLabel = s.getState().doc.nodes[sym?.rootId as string]?.children[0] as string;
    refused(
      s,
      () => s.dispatch('updateNodeProps', { id: defLabel, props: { text: 'Non' } }),
      'editorMode.notEditable',
    );
  });

  it('Design mode changes everything', () => {
    const s = delivered([], 'designer');
    const px = { value: 12, unit: 'px' as const };
    expect(
      s.dispatch('updateNodeStyle', { id: 'nlocked01', breakpoint: 'base', set: { fontSize: px } }).ok,
    ).toBe(true);
    expect(s.dispatch('removeNode', { id: 'nteam0001' }).ok).toBe(true);
  });
});
