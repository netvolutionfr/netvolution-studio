import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Collection,
  canBind,
  type DocNode,
  type Entry,
  type Field,
  fieldText,
  loadSite,
  type RenderContext,
  type Site,
  viewProps,
} from '@ns/core';
import { describe, expect, it } from 'vitest';
import { registry } from './definitions.ts';

const fields: Field[] = [
  { id: 'title', label: 'Title', type: 'text' },
  { id: 'body', label: 'Body', type: 'longText' },
  { id: 'price', label: 'Price', type: 'number', decimals: 2 },
  { id: 'day', label: 'Day', type: 'date' },
  { id: 'kind', label: 'Kind', type: 'select', options: [{ value: 'a', label: 'Option A' }] },
  { id: 'rich', label: 'Rich', type: 'richText' },
  { id: 'photo', label: 'Photo', type: 'image' },
  { id: 'more', label: 'More', type: 'link' },
];
const collection: Collection = { id: 'things', name: 'Things', singular: 'Thing', fields };
const values = {
  title: 'Hello',
  body: 'First paragraph.\n\nSecond paragraph.',
  price: 1234.5,
  day: '2026-02-01',
  kind: 'a',
  rich: [
    [{ text: 'See ' }, { text: 'home', link: { kind: 'page', pageId: 'phome000001' } }],
    [{ text: 'Two' }],
  ],
  photo: 'aphoto00001',
  more: { kind: 'url', href: 'https://example.com/' },
} as unknown as Entry['values'];

/**
 * The meaning of a binding, as specified (CO-03): the field's value replaces the property, converted to
 * its shape, then the component renders as usual. The content runtime must give the same view props.
 */
function expected(site: Site, ctx: RenderContext, node: DocNode, prop: string, field: Field) {
  const def = registry.get(node.type);
  const control = def?.fields.find((f) => f.prop === prop);
  const props: Record<string, unknown> = { ...node.props };
  const value = values[field.id];
  if (control?.kind === 'richText') {
    const paragraphs =
      field.type === 'richText'
        ? (value as never)
        : (fieldText(field, value, 'fr') ?? '').split(/\n{2,}/).map((p) => [{ text: p }]);
    props[prop] = control.paragraphs
      ? paragraphs
      : (paragraphs as unknown[][]).flatMap((runs, i) => (i ? [{ text: '\n' }, ...runs] : runs));
  } else if (control?.kind === 'asset') {
    props[prop] = value;
    const asset = site.assets[value as string];
    if ('alt' in props && asset && 'alt' in asset && asset.alt) props.alt = asset.alt;
  } else if (control?.kind === 'link') props[prop] = value;
  else props[prop] = fieldText(field, value, 'fr');
  return def?.resolve ? def.resolve(props as never, ctx, node) : props;
}

describe('content runtime (CO-09)', () => {
  it('gives every bindable property of every component the view props of the component itself', () => {
    const file = join(import.meta.dirname, '../../../fixtures/blank.json');
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Site;
    const loaded = loadSite(
      {
        ...raw,
        settings: { ...raw.settings, lang: 'fr' },
        collections: [collection],
        assets: {
          ...raw.assets,
          aphoto00001: {
            id: 'aphoto00001',
            kind: 'image',
            file: 'photo.jpg',
            mime: 'image/jpeg',
            width: 800,
            height: 600,
            alt: 'A photo',
          },
        },
      },
      registry,
    );
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.diagnostics));
    const site = loaded.doc;
    const ctx: RenderContext = { site, pageId: site.pages[0]?.id ?? '' };
    const scope = { collection, id: 'eaaaaaaaaaa', values };
    let pairs = 0;
    for (const def of registry.list()) {
      for (const control of def.fields) {
        for (const field of fields) {
          if (!canBind(control, field)) continue;
          for (const decorative of def.type === 'image' ? [false, true] : [false]) {
            const node: DocNode = {
              id: 'nprobe00001',
              type: def.type,
              props: { ...(def.defaults.props as Record<string, never>), ...(decorative && { decorative }) },
              style: {},
              children: [],
              bindings: { [control.prop]: { field: field.id } },
            };
            const label = `${def.type}.${control.prop} ← ${field.type}${decorative ? ' (decorative)' : ''}`;
            expect(viewProps(ctx, node, registry, scope), label).toEqual(
              expected(site, ctx, node, control.prop, field),
            );
            pairs++;
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(50);
  });
});
