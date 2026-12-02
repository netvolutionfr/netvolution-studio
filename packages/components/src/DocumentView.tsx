import {
  type EntryScope,
  listItems,
  nodeClassName,
  pageRoots,
  type RenderContext,
  viewProps,
} from '@ns/core';
import { registry } from './definitions.ts';
import { type View, views } from './views.ts';

function NodeView({ ctx, id, scope }: { ctx: RenderContext; id: string; scope?: EntryScope | undefined }) {
  const node = ctx.site.nodes[id];
  const Component = node && (views[node.type as keyof typeof views] as View<unknown> | undefined);
  if (!node || !Component) return null;
  // A collection list repeats its item template, each one with its entry (CO-04).
  const children =
    node.type === 'collection-list'
      ? listItems(ctx.site, node, ctx.entries, ctx.entry)
      : node.children.map((c) => ({ key: c, id: c, scope }));
  return (
    <Component className={nodeClassName(node)} props={viewProps(ctx, node, registry, scope)}>
      {children.length
        ? children.map((c) => <NodeView key={c.key} ctx={ctx} id={c.id} scope={c.scope ?? scope} />)
        : undefined}
    </Component>
  );
}

/** Canvas renderer of one page. Must produce the same DOM as the exported page (see tests/fidelity). */
export function DocumentView(ctx: RenderContext) {
  // The entry of a detail page feeds the page's own nodes, not the shared header and footer.
  const root = ctx.site.pages.find((p) => p.id === ctx.pageId)?.rootId;
  return pageRoots(ctx.site, ctx.pageId).map((id) => (
    <NodeView key={id} ctx={ctx} id={id} scope={id === root ? ctx.entry : undefined} />
  ));
}
