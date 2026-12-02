import { issueMessage, type Message, msg } from '../i18n/index.ts';
import { fieldAssets, type Registry } from '../registry/registry.ts';
import { checkCustomCss } from '../style/custom.ts';
import { backgroundAssets, STYLE_GROUPS, type StyleProperty } from '../style/schema.ts';
import { EMPTY_TOKENS, tokenRefs } from '../style/tokens.ts';
import { assetLinkTargets, entryLinkTargets, pageLinkTargets, pagePath } from './links.ts';
import { migrate, OLDEST_VERSION } from './migrate.ts';
import { isPicture, SCHEMA_VERSION, type Site, siteSchema, subtree } from './schema.ts';

export type DiagnosticCode =
  | 'invalid-document'
  | 'unsupported-version'
  | 'schema'
  | 'node-id-mismatch'
  | 'duplicate-breakpoint'
  | 'missing-root'
  | 'missing-node'
  | 'cycle'
  | 'multiple-parents'
  | 'orphan-node'
  | 'unknown-component'
  | 'child-not-allowed'
  | 'invalid-props'
  | 'unknown-breakpoint'
  | 'missing-asset'
  | 'style-not-allowed'
  | 'duplicate-page'
  | 'duplicate-slug'
  | 'invalid-slug'
  | 'missing-page'
  | 'missing-token'
  | 'duplicate-id'
  | 'missing-layout'
  | 'missing-menu'
  | 'missing-collection'
  | 'invalid-field'
  | 'invalid-css';

export type Diagnostic = {
  code: DiagnosticCode;
  message: Message;
  path: (string | number)[];
  nodeId?: string;
};

export type LoadResult = { ok: true; doc: Site } | { ok: false; diagnostics: Diagnostic[] };

/** The single entry point for untrusted documents: version, migrations, schema, then semantics. */
export function loadSite(input: unknown, registry: Registry): LoadResult {
  const version = (input as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof input !== 'object' || input === null || typeof version !== 'number') {
    return fail('invalid-document', msg('diagnostics.invalidDocument'), ['schemaVersion']);
  }
  if (!Number.isInteger(version) || version < OLDEST_VERSION || version > SCHEMA_VERSION) {
    return fail(
      'unsupported-version',
      msg('diagnostics.unsupportedVersion', { version, oldest: OLDEST_VERSION, latest: SCHEMA_VERSION }),
      ['schemaVersion'],
    );
  }
  const parsed = siteSchema.safeParse(migrate(input as Record<string, unknown>));
  if (!parsed.success) {
    return {
      ok: false,
      diagnostics: parsed.error.issues.map((i) => ({
        code: 'schema',
        message: issueMessage(i.message),
        path: i.path.map((p) => (typeof p === 'symbol' ? String(p) : p)),
      })),
    };
  }
  const diagnostics = validateSemantics(parsed.data, registry);
  return diagnostics.length ? { ok: false, diagnostics } : { ok: true, doc: parsed.data };
}

export const serializeSite = (doc: Site) => `${JSON.stringify(doc, null, 2)}\n`;

/** Slug segments that would collide with generated files or routes of the export. */
const RESERVED_FIRST = new Set(['404', 'media']);

function fail(code: DiagnosticCode, message: Message, path: Diagnostic['path']): LoadResult {
  return { ok: false, diagnostics: [{ code, message, path }] };
}

function validateSemantics(doc: Site, registry: Registry): Diagnostic[] {
  const out: Diagnostic[] = [];
  const add = (code: DiagnosticCode, message: Message, path: Diagnostic['path'], nodeId?: string) =>
    out.push(nodeId ? { code, message, path, nodeId } : { code, message, path });

  const bpIds = new Set<string>();
  const widths = new Set<number>();
  doc.breakpoints.forEach((bp, i) => {
    if (bpIds.has(bp.id) || widths.has(bp.maxWidth)) {
      add('duplicate-breakpoint', msg('diagnostics.duplicateBreakpoint', { id: bp.id, width: bp.maxWidth }), [
        'breakpoints',
        i,
      ]);
    }
    bpIds.add(bp.id);
    widths.add(bp.maxWidth);
  });

  const pageIds = new Set<string>();
  const slugs = new Set<string>();
  doc.pages.forEach((page, i) => {
    const path = ['pages', i];
    if (pageIds.has(page.id))
      add('duplicate-page', msg('diagnostics.duplicatePage', { id: page.id }), [...path, 'id']);
    pageIds.add(page.id);
    if (slugs.has(page.slug))
      add('duplicate-slug', msg('diagnostics.duplicateSlug', { slug: page.slug }), [...path, 'slug']);
    slugs.add(page.slug);
    const home = page.id === doc.settings.homePageId;
    const segments = page.slug.split('/');
    if (home !== (page.slug === '')) {
      add('invalid-slug', home ? msg('diagnostics.homeSlug') : msg('diagnostics.emptySlug'), [
        ...path,
        'slug',
      ]);
    } else if (RESERVED_FIRST.has(segments[0] as string) || segments.includes('index')) {
      add('invalid-slug', msg('diagnostics.reservedSlug', { slug: page.slug }), [...path, 'slug']);
    }
  });
  if (!pageIds.has(doc.settings.homePageId)) {
    add('missing-page', msg('diagnostics.missingHome', { id: doc.settings.homePageId }), [
      'settings',
      'homePageId',
    ]);
  }

  const tokens = doc.tokens ?? EMPTY_TOKENS;
  const checkRefs = (decls: Record<string, unknown>, path: Diagnostic['path'], nodeId?: string) => {
    for (const ref of tokenRefs(decls)) {
      if (!tokens[ref.kind][ref.id])
        add('missing-token', msg('diagnostics.missingToken', { id: ref.id }), [...path, ref.prop], nodeId);
    }
  };
  const checkBreakpoints = (keys: string[], path: Diagnostic['path']) => {
    for (const bp of keys) {
      if (bp !== 'base' && !bpIds.has(bp))
        add('unknown-breakpoint', msg('diagnostics.unknownBreakpoint', { id: bp }), [...path, bp]);
    }
  };
  for (const [id, size] of Object.entries(tokens.sizes))
    checkBreakpoints(Object.keys(size.value), ['tokens', 'sizes', id, 'value']);
  for (const [id, text] of Object.entries(tokens.textStyles)) {
    checkBreakpoints(Object.keys(text.style), ['tokens', 'textStyles', id, 'style']);
    for (const [bp, decls] of Object.entries(text.style))
      checkRefs(decls, ['tokens', 'textStyles', id, 'style', bp]);
  }

  // Layouts and shared components share the page id space (the editor opens any of them).
  const layoutRoles = new Map<string, string>();
  (doc.layouts ?? []).forEach((l, i) => {
    if (pageIds.has(l.id) || layoutRoles.has(l.id))
      add('duplicate-id', msg('diagnostics.duplicateLayout', { id: l.id }), ['layouts', i, 'id']);
    layoutRoles.set(l.id, l.role);
  });
  const symbols = new Map((doc.symbols ?? []).map((sym) => [sym.id, sym]));
  (doc.symbols ?? []).forEach((sym, i) => {
    if (
      pageIds.has(sym.id) ||
      layoutRoles.has(sym.id) ||
      (doc.symbols ?? []).findIndex((x) => x.id === sym.id) !== i
    )
      add('duplicate-id', msg('diagnostics.duplicateSymbol', { id: sym.id }), ['symbols', i, 'id']);
    // A parameter whose target changed is a warning of checkSite: editing a definition stays possible.
  });
  // Instances: existing definition, known version, and no definition containing itself (ADR-0011).
  const uses = new Map<string, Set<string>>();
  for (const sym of doc.symbols ?? []) {
    uses.set(
      sym.id,
      new Set(subtree(doc, sym.rootId).flatMap((id) => doc.nodes[id]?.instance?.symbolId ?? [])),
    );
  }
  for (const [key, node] of Object.entries(doc.nodes)) {
    const ref = node.instance;
    if (!ref) continue;
    const sym = symbols.get(ref.symbolId);
    if (!sym)
      add(
        'missing-node',
        msg('diagnostics.missingSymbol', { id: ref.symbolId }),
        ['nodes', key, 'instance'],
        key,
      );
    else if (ref.version > sym.version)
      add(
        'invalid-props',
        msg('diagnostics.unknownVersion', { version: ref.version, name: sym.name }),
        ['nodes', key, 'instance'],
        key,
      );
  }
  /** Whether component `from` contains `target`, directly or through nested instances. */
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return [...(uses.get(from) ?? [])].some((u) => reaches(u, target, seen));
  };
  (doc.symbols ?? []).forEach((sym, i) => {
    if ([...(uses.get(sym.id) ?? [])].some((u) => reaches(u, sym.id)))
      add('cycle', msg('diagnostics.selfContaining', { name: sym.name }), ['symbols', i]);
  });

  const checkChoice = (choice: Site['settings']['defaultLayouts'], path: Diagnostic['path']) => {
    for (const role of ['header', 'footer'] as const) {
      const id = choice?.[role];
      if (id && layoutRoles.get(id) !== role)
        add(
          'missing-layout',
          msg(role === 'header' ? 'diagnostics.missingHeader' : 'diagnostics.missingFooter', { id }),
          [...path, role],
        );
    }
  };
  checkChoice(doc.settings.defaultLayouts, ['settings', 'defaultLayouts']);
  doc.pages.forEach((p, i) => {
    checkChoice(p.layouts, ['pages', i, 'layouts']);
  });

  const menuIds = new Set<string>();
  (doc.menus ?? []).forEach((menu, i) => {
    if (menuIds.has(menu.id))
      add('duplicate-id', msg('diagnostics.duplicateMenu', { id: menu.id }), ['menus', i, 'id']);
    menuIds.add(menu.id);
    const itemIds = menu.items.flatMap((item) => [item.id, ...(item.children ?? []).map((c) => c.id)]);
    if (new Set(itemIds).size !== itemIds.length)
      add('duplicate-id', msg('diagnostics.duplicateMenuItems', { id: menu.id }), ['menus', i, 'items']);
    for (const assetId of assetLinkTargets(menu.items)) {
      if (!doc.assets[assetId])
        add('missing-asset', msg('diagnostics.linkMissingAsset', { id: assetId }), ['menus', i, 'items']);
    }
    for (const pageId of pageLinkTargets(menu.items)) {
      if (!pageIds.has(pageId))
        add('missing-page', msg('diagnostics.linkMissingPage', { id: pageId }), ['menus', i, 'items']);
    }
  });

  doc.pages.forEach((p, i) => {
    const image = p.seo?.image;
    if (image && !isPicture(doc.assets[image]))
      add('missing-asset', msg('diagnostics.missingShareImage', { id: image }), ['pages', i, 'seo', 'image']);
  });
  const paths = new Set(doc.pages.map((p) => pagePath(p.slug)));
  const froms = new Set<string>();
  (doc.redirects ?? []).forEach((r, i) => {
    const from = r.from.endsWith('/') ? r.from : `${r.from}/`;
    if (froms.has(from))
      add('duplicate-id', msg('diagnostics.duplicateRedirect', { from: r.from }), ['redirects', i, 'from']);
    froms.add(from);
    if (paths.has(from))
      add('invalid-slug', msg('diagnostics.redirectFromPage', { from: r.from }), ['redirects', i, 'from']);
    for (const target of pageLinkTargets(r.to))
      if (!pageIds.has(target))
        add('missing-page', msg('diagnostics.redirectMissingPage', { id: target }), ['redirects', i, 'to']);
    for (const target of assetLinkTargets(r.to))
      if (!doc.assets[target])
        add('missing-asset', msg('diagnostics.redirectMissingAsset', { id: target }), ['redirects', i, 'to']);
  });

  const collectionIds = new Set<string>();
  for (const c of doc.collections ?? []) collectionIds.add(c.id);
  const seenCollections = new Set<string>();
  doc.collections?.forEach((c, i) => {
    const path = ['collections', i];
    if (seenCollections.has(c.id))
      add('duplicate-id', msg('diagnostics.duplicateCollection', { id: c.id }), [...path, 'id']);
    seenCollections.add(c.id);
    const fieldIds = new Set<string>();
    c.fields.forEach((f, j) => {
      const fieldPath = [...path, 'fields', j];
      if (fieldIds.has(f.id))
        add('duplicate-id', msg('diagnostics.duplicateField', { collection: c.id, id: f.id }), [
          ...fieldPath,
          'id',
        ]);
      fieldIds.add(f.id);
      if (f.type === 'reference' && !collectionIds.has(f.collection))
        add('missing-collection', msg('diagnostics.missingCollection', { id: f.collection }), [
          ...fieldPath,
          'collection',
        ]);
      if (f.type === 'number' && f.min !== undefined && f.max !== undefined && f.min > f.max)
        add('invalid-field', msg('diagnostics.fieldRange', { id: f.id }), fieldPath);
      if (f.type === 'select' && new Set(f.options.map((o) => o.value)).size !== f.options.length)
        add('invalid-field', msg('diagnostics.duplicateOption', { id: f.id }), [...fieldPath, 'options']);
    });
  });

  // Detail pages (CO-05): one per collection, never the home page, SEO fields of the collection.
  const detailOf = new Set<string>();
  doc.pages.forEach((page, i) => {
    const detail = page.detail;
    if (!detail) return;
    const path = ['pages', i, 'detail'];
    const collection = doc.collections?.find((c) => c.id === detail.collection);
    if (!collection) {
      add('missing-collection', msg('diagnostics.missingCollection', { id: detail.collection }), path);
      return;
    }
    if (detailOf.has(detail.collection))
      add('duplicate-id', msg('diagnostics.duplicateDetail', { name: collection.name }), path);
    detailOf.add(detail.collection);
    if (page.id === doc.settings.homePageId) add('invalid-slug', msg('diagnostics.detailHome'), path);
    for (const key of ['title', 'description', 'image'] as const) {
      const id = detail[key];
      if (id && !collection.fields.some((f) => f.id === id))
        add('invalid-field', msg('diagnostics.missingField', { id }), [...path, key]);
    }
  });
  // Links to entries: their collection exists (the entry itself is in the database: checkSite).
  const checkEntryLinks = (value: unknown, path: Diagnostic['path'], nodeId?: string) => {
    for (const target of entryLinkTargets(value))
      if (!collectionIds.has(target.collection))
        add(
          'missing-collection',
          msg('diagnostics.missingCollection', { id: target.collection }),
          path,
          nodeId,
        );
  };
  (doc.menus ?? []).forEach((m, i) => {
    checkEntryLinks(m.items, ['menus', i, 'items']);
  });
  (doc.redirects ?? []).forEach((r, i) => {
    checkEntryLinks(r.to, ['redirects', i, 'to']);
  });

  if (doc.customCss) {
    const css = checkCustomCss(doc.customCss);
    if (!css.ok)
      for (const e of css.errors)
        add('invalid-css', msg('diagnostics.customCss', { line: e.line, message: e.message }), ['customCss']);
    else
      for (const id of css.assets)
        if (!isPicture(doc.assets[id]))
          add('missing-asset', msg('diagnostics.customCssImage', { id }), ['customCss']);
  }

  for (const [key, asset] of Object.entries(doc.assets)) {
    if (asset.id !== key)
      add('node-id-mismatch', msg('diagnostics.idMismatch', { key, id: asset.id }), ['assets', key]);
  }

  for (const [key, node] of Object.entries(doc.nodes)) {
    const path = ['nodes', key];
    if (node.id !== key)
      add('node-id-mismatch', msg('diagnostics.idMismatch', { key, id: node.id }), path, key);
    const def = registry.get(node.type);
    if (!def) {
      add(
        'unknown-component',
        msg('diagnostics.unknownComponent', { type: node.type }),
        [...path, 'type'],
        key,
      );
      continue;
    }
    const props = def.props.safeParse(node.props);
    if (!props.success) {
      for (const i of props.error.issues) {
        add('invalid-props', issueMessage(i.message), [...path, 'props', ...i.path.map(String)], key);
      }
    }
    for (const ref of fieldAssets(def, node.props)) {
      const asset = doc.assets[ref.id];
      if (!asset)
        add(
          'missing-asset',
          msg('diagnostics.missingAsset', { id: ref.id }),
          [...path, 'props', ref.prop],
          key,
        );
      else if (!ref.accept.includes(asset.kind))
        add(
          'missing-asset',
          msg('diagnostics.assetKind', { kind: asset.kind }),
          [...path, 'props', ref.prop],
          key,
        );
    }
    for (const prop of Object.keys(node.bindings ?? {})) {
      const f = def.fields.find((x) => x.prop === prop);
      if (!f || !['text', 'textarea', 'richText', 'asset', 'link'].includes(f.kind))
        add(
          'invalid-props',
          msg('diagnostics.bindingProp', { prop, type: node.type }),
          [...path, 'bindings', prop],
          key,
        );
    }
    for (const f of def.fields) {
      const ref = node.props[f.prop];
      if (f.kind === 'collection' && ref !== null && !(typeof ref === 'string' && collectionIds.has(ref)))
        add(
          'missing-collection',
          msg('diagnostics.missingCollection', { id: String(ref) }),
          [...path, 'props', f.prop],
          key,
        );
      if (
        f.kind === 'menu' &&
        ref !== null &&
        ref !== undefined &&
        !(typeof ref === 'string' && menuIds.has(ref))
      ) {
        add(
          'missing-menu',
          msg('diagnostics.missingMenu', { id: String(ref) }),
          [...path, 'props', f.prop],
          key,
        );
      }
    }
    checkEntryLinks(node.props, [...path, 'props'], key);
    for (const assetId of assetLinkTargets(node.props)) {
      if (!doc.assets[assetId])
        add('missing-asset', msg('diagnostics.linkMissingAsset', { id: assetId }), [...path, 'props'], key);
    }
    for (const pageId of pageLinkTargets(node.props)) {
      if (!pageIds.has(pageId))
        add('missing-page', msg('diagnostics.linkMissingPage', { id: pageId }), [...path, 'props'], key);
    }
    const allowed = new Set<string>(
      def.styleGroups.flatMap((g) => STYLE_GROUPS[g] as readonly StyleProperty[]),
    );
    for (const assetId of backgroundAssets(node.style)) {
      if (!isPicture(doc.assets[assetId]))
        add('missing-asset', msg('diagnostics.missingBackground', { id: assetId }), [...path, 'style'], key);
    }
    for (const [bp, decls] of Object.entries(node.style)) {
      if (bp !== 'base' && !bpIds.has(bp))
        add(
          'unknown-breakpoint',
          msg('diagnostics.unknownBreakpoint', { id: bp }),
          [...path, 'style', bp],
          key,
        );
      checkRefs(decls, [...path, 'style', bp], key);
      for (const prop of Object.keys(decls)) {
        if (!allowed.has(prop)) {
          add(
            'style-not-allowed',
            msg('diagnostics.styleNotAllowed', { prop, type: node.type }),
            [...path, 'style', bp, prop],
            key,
          );
        }
      }
    }
    node.children.forEach((childId, i) => {
      const child = doc.nodes[childId];
      if (!child)
        add('missing-node', msg('diagnostics.missingChild', { id: childId }), [...path, 'children', i], key);
      else if (registry.get(child.type) && !registry.canContain(node.type, child.type)) {
        add(
          'child-not-allowed',
          msg('diagnostics.childNotAllowed', { child: child.type, parent: node.type }),
          [...path, 'children', i],
          key,
        );
      }
    });
  }

  // Walk from every page root: each node must be reached exactly once.
  const roots = new Set<string>();
  const parents = new Map<string, string>();
  const onPath = new Set<string>();
  const walk = (id: string) => {
    const stack = [{ id, child: 0 }];
    onPath.add(id);
    while (stack.length) {
      const frame = stack[stack.length - 1] as { id: string; child: number };
      const children = doc.nodes[frame.id]?.children ?? [];
      if (frame.child >= children.length) {
        onPath.delete(frame.id);
        stack.pop();
        continue;
      }
      const childId = children[frame.child++] as string;
      if (onPath.has(childId)) {
        add(
          'cycle',
          msg('diagnostics.cycle', { id: frame.id, child: childId }),
          ['nodes', frame.id, 'children'],
          frame.id,
        );
      } else if (parents.has(childId) || roots.has(childId)) {
        add(
          'multiple-parents',
          msg('diagnostics.multipleParents', { id: childId }),
          ['nodes', frame.id, 'children'],
          childId,
        );
      } else if (doc.nodes[childId]) {
        parents.set(childId, frame.id);
        onPath.add(childId);
        stack.push({ id: childId, child: 0 });
      }
    }
  };
  const rooted: [string, { rootId: string }[]][] = [
    ['pages', doc.pages],
    ['layouts', doc.layouts ?? []],
    ['symbols', doc.symbols ?? []],
  ];
  for (const [list, owners] of rooted) {
    owners.forEach(({ rootId }, i) => {
      if (!doc.nodes[rootId]) {
        add('missing-root', msg('diagnostics.missingRoot', { id: rootId }), [list, i, 'rootId']);
      } else if (roots.has(rootId) || parents.has(rootId)) {
        add(
          'multiple-parents',
          msg('diagnostics.multipleParents', { id: rootId }),
          [list, i, 'rootId'],
          rootId,
        );
      } else {
        roots.add(rootId);
        walk(rootId);
      }
    });
  }
  for (const id of Object.keys(doc.nodes)) {
    if (!roots.has(id) && !parents.has(id))
      add('orphan-node', msg('diagnostics.orphan', { id }), ['nodes', id], id);
  }
  // Collection lists (CO-04): an item template and an optional empty state. Bindings need an entry:
  // the node must be inside a list or on a detail page.
  const detailRoots = new Set(doc.pages.flatMap((p) => (p.detail ? [p.rootId] : [])));
  const paginated = new Set<string>();
  for (const [id, node] of Object.entries(doc.nodes)) {
    if (node.type === 'collection-list' && node.children.length > 2)
      add('child-not-allowed', msg('diagnostics.listChildren'), ['nodes', id, 'children'], id);
    // A paginated list gives its page numbered addresses: one list per ordinary page (CO-04).
    if (node.type === 'collection-list' && node.props.paginate === true) {
      let root = id;
      for (let up = parents.get(id); up; up = parents.get(up)) root = up;
      const page = doc.pages.find((p) => p.rootId === root);
      if (!page || page.detail)
        add('invalid-props', msg('diagnostics.paginatedList'), ['nodes', id, 'props', 'paginate'], id);
      else if (paginated.has(root))
        add('invalid-props', msg('diagnostics.paginatedLists'), ['nodes', id, 'props', 'paginate'], id);
      paginated.add(root);
    }
    if (!node.bindings) continue;
    // Inside a list, or on a detail page (the page's root carries its entry).
    let up: string | undefined = id;
    while (up && doc.nodes[up]?.type !== 'collection-list' && !detailRoots.has(up)) up = parents.get(up);
    if (!up) add('invalid-props', msg('diagnostics.bindingOutside'), ['nodes', id, 'bindings'], id);
  }
  return out;
}
