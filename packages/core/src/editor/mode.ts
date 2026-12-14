import { type DocNode, nodeAtPath, type Site, subtree } from '../document/schema.ts';
import { type Message, msg } from '../i18n/index.ts';
import type { Registry } from '../registry/registry.ts';

/**
 * Editor mode (ADR-0031, EM-06): whether `after` only changes what the editor may change in `before`.
 * One check for every write path (commands, batches, the AI assistant, later the server on save):
 * it compares the two versions instead of each command's parameters, so a new command cannot bypass
 * it. Returns why the change is refused, or null. In Design mode, everything is allowed.
 */
export function editorRefusal(before: Site, after: Site, registry: Registry): Message | null {
  if (before.editor?.mode !== 'editor') return null;
  const rights = new Set(before.editor.rights ?? []);

  // Site-level fields: frozen, except the media library, the pages and the menus (below).
  const frozen = (s: Site) => ({ ...s, pages: 0, nodes: 0, assets: 0, menus: 0 });
  if (!same(frozen(before), frozen(after))) return msg('editorMode.design');
  if (!same(before.menus, after.menus)) {
    if (!rights.has('menus.edit')) return msg('editorMode.menus');
    const names = (s: Site) => (s.menus ?? []).map((m) => [m.id, m.name]);
    if (!same(names(before), names(after))) return msg('editorMode.design');
  }

  const editBefore = editableProps(before, registry);
  const editAfter = editableProps(after, registry);
  /** Nodes added or removed with a whole page or a repeated item. */
  const accounted = new Set<string>();

  // Pages: title and SEO; included or not with `pages.delete`; new ones from a page template.
  const pagesBefore = new Map(before.pages.map((p) => [p.id, p]));
  const pagesAfter = new Map(after.pages.map((p) => [p.id, p]));
  const order = (from: Site, other: Map<string, unknown>) =>
    from.pages.filter((p) => other.has(p.id)).map((p) => p.id);
  if (!same(order(before, pagesAfter), order(after, pagesBefore))) return msg('editorMode.design');
  for (const page of before.pages) {
    const next = pagesAfter.get(page.id);
    if (!next) {
      if (!rights.has('pages.delete') || page.template) return msg('editorMode.pagesDelete');
      for (const id of subtree(before, page.rootId)) accounted.add(id);
      continue;
    }
    const fixed = (p: typeof page) => ({ ...p, title: 0, seo: 0, publish: 0 });
    if (!same(fixed(page), fixed(next))) return msg('editorMode.design');
    if (page.publish !== next.publish && !rights.has('pages.delete')) return msg('editorMode.pagesDelete');
  }
  for (const page of after.pages) {
    if (pagesBefore.has(page.id)) continue;
    if (!rights.has('pages.create')) return msg('editorMode.pagesCreate');
    const shape = canon(shapeOf(after, page.rootId, editAfter));
    const model = before.pages.some(
      (t) => t.template && canon(shapeOf(before, t.rootId, editBefore)) === shape,
    );
    if (page.template || page.detail || page.layouts || !model) return msg('editorMode.pageTemplate');
    for (const id of subtree(after, page.rootId)) accounted.add(id);
  }

  // Nodes present in both versions.
  const repeatable = repeatableNodes(before);
  for (const [id, node] of Object.entries(after.nodes)) {
    const old = before.nodes[id];
    if (!old || old === node) continue;
    const fixed = (n: DocNode) => ({
      ...n,
      props: 0,
      children: 0,
      instance: n.instance && { ...n.instance, overrides: 0 },
    });
    if (!same(fixed(old), fixed(node))) return msg('editorMode.design');
    const allowed = editBefore.get(id);
    if (!same(old.instance?.overrides, node.instance?.overrides) && !allowed?.has(OVERRIDES))
      return msg('editorMode.notEditable');
    for (const key of new Set([...Object.keys(old.props), ...Object.keys(node.props)]))
      if (!same(old.props[key], node.props[key]) && !allowed?.has(key)) return msg('editorMode.notEditable');
    if (same(old.children, node.children)) continue;

    // A repeatable container: its children are reordered, removed, or copies of one of them.
    const repeat = repeatable.has(id) ? old.editable?.repeat : undefined;
    if (!repeat) return msg('editorMode.structure');
    if (node.children.length < repeat.min || node.children.length > repeat.max)
      return msg('editorMode.repeatCount', { min: repeat.min, max: repeat.max });
    const models = new Set(old.children.map((c) => canon(shapeOf(before, c, editBefore))));
    for (const child of node.children) {
      if (old.children.includes(child)) continue;
      if (before.nodes[child] || !models.has(canon(shapeOf(after, child, editAfter))))
        return msg('editorMode.repeatModel');
      for (const added of subtree(after, child)) accounted.add(added);
    }
    for (const child of old.children)
      if (!node.children.includes(child)) for (const gone of subtree(before, child)) accounted.add(gone);
  }
  for (const id of Object.keys(after.nodes))
    if (!before.nodes[id] && !accounted.has(id)) return msg('editorMode.structure');
  for (const id of Object.keys(before.nodes))
    if (!after.nodes[id] && !accounted.has(id)) return msg('editorMode.structure');

  // Constraints of the designer, on the content that changed.
  for (const [id, node] of Object.entries(after.nodes)) {
    const old = before.nodes[id];
    if (old === node) continue;
    for (const [prop, rule] of Object.entries(node.editable?.constraints ?? {})) {
      const value = node.props[prop];
      if (old && same(old.props[prop], value)) continue;
      if (rule.required && isEmpty(value)) return msg('editorMode.required');
      if (rule.maxLength && plainText(value).length > rule.maxLength)
        return msg('editorMode.maxLength', { max: rule.maxLength });
    }
  }
  return null;
}

/** Marks an instance root whose parameter values (`instance.overrides`) the editor may change. */
const OVERRIDES = '#overrides';

/**
 * Props an editor may change, by node: the content props of the nodes marked `content`; inside an
 * instance of a reusable component, only its parameters, when its root is marked. Nothing in the
 * definitions of the reusable components.
 */
export function editableProps(site: Site, registry: Registry): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const locked = lockedNodes(site);
  for (const node of Object.values(site.nodes)) {
    if (!node.editable?.content || locked.definitions.has(node.id)) continue;
    if (node.instance) {
      out.set(node.id, (out.get(node.id) ?? new Set()).add(OVERRIDES));
      const symbol = site.symbols?.find((s) => s.id === node.instance?.symbolId);
      for (const param of symbol?.params ?? []) {
        const target = nodeAtPath(site, node.id, param.path);
        if (target) out.set(target.id, (out.get(target.id) ?? new Set()).add(param.prop));
      }
    } else if (!locked.instances.has(node.id)) {
      const props = registry.get(node.type)?.content ?? [];
      out.set(node.id, new Set([...(out.get(node.id) ?? []), ...props]));
    }
  }
  return out;
}

/** Containers whose children an editor may change: marked `repeat`, outside reusable components. */
function repeatableNodes(site: Site) {
  const locked = lockedNodes(site);
  return new Set(
    Object.values(site.nodes)
      .filter((n) => n.editable?.repeat && !locked.definitions.has(n.id) && !locked.instances.has(n.id))
      .map((n) => n.id),
  );
}

/** Nodes of the reusable component definitions, and the nodes of their instances. */
function lockedNodes(site: Site) {
  const definitions = new Set((site.symbols ?? []).flatMap((s) => subtree(site, s.rootId)));
  const instances = new Set(
    Object.values(site.nodes)
      .filter((n) => n.instance)
      .flatMap((n) => subtree(site, n.id)),
  );
  return { definitions, instances };
}

/** What a copy keeps from its model: everything but the ids and the props the editor may change. */
function shapeOf(site: Site, id: string, editable: Map<string, Set<string>>): unknown {
  const node = site.nodes[id];
  if (!node) return null;
  const own = editable.get(id);
  const { id: _id, children, props, instance, ...rest } = node;
  return {
    ...rest,
    props: Object.fromEntries(Object.entries(props).filter(([k]) => !own?.has(k))),
    instance: instance && { symbolId: instance.symbolId, version: instance.version },
    children: children.map((c) => shapeOf(site, c, editable)),
  };
}

/** JSON with sorted keys, so that two equal values compare equal whatever their key order. */
const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
const same = (a: unknown, b: unknown) => canon(a) === canon(b);

/** No value, a blank text, or a rich text whose runs are all blank. */
function isEmpty(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === 'string') return !v.trim();
  if (Array.isArray(v)) return v.every(isEmpty);
  const text = (v as { text?: unknown }).text;
  return typeof v === 'object' && typeof text === 'string' && !text.trim();
}

/** Plain text of a content value: a string, or the runs of a rich text, joined. */
function plainText(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(plainText).join('');
  if (v && typeof v === 'object' && typeof (v as { text?: unknown }).text === 'string')
    return (v as { text: string }).text;
  return '';
}
