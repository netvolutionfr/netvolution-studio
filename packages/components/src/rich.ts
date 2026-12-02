import { contentText, type Inline, linkHref, type RenderContext } from '@ns/core';

export { type Inline, inlineSchema, runsSchema } from '@ns/core';

/** Texts a component writes into the site (accessible names, buttons), in the site language (ADR-0024). */
export const siteText = (ctx: RenderContext) => contentText(ctx.site.settings.lang);

export const resolveRuns = (runs: readonly Inline[], { site, basePath, mediaBase, entries }: RenderContext) =>
  runs.map(({ link, ...run }) =>
    link ? { ...run, href: linkHref(link, site, basePath, mediaBase, entries) } : run,
  );
