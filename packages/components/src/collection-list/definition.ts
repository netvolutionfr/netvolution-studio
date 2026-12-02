import { t } from '@ns/core';
import { z } from 'zod';
import { defineComponent } from '../define.ts';

/**
 * Collection list (CO-04): repeats its first child, the item template, for every entry selected;
 * its second child, optional, is shown when no entry matches. A grid, laid out like one.
 */
export const collectionList = defineComponent({
  type: 'collection-list',
  version: 1,
  label: t('components.collectionList.name'),
  category: 'layout',
  props: z.strictObject({
    collection: z.string().nullable(),
    sortBy: z.string().max(40),
    sortDir: z.enum(['asc', 'desc']),
    limit: z.number().int().min(1).max(100),
    filterField: z.string().max(40),
    filterOp: z.enum(['equals', 'contains', 'before', 'after', 'sameAs', 'refersTo']),
    filterValue: z.string().max(200),
  }),
  defaults: {
    props: {
      collection: null,
      sortBy: 'updatedAt',
      sortDir: 'desc',
      limit: 12,
      filterField: '',
      filterOp: 'equals',
      filterValue: '',
    },
    style: { base: { columns: 3, gap: { value: 24, unit: 'px' } } },
  },
  children: 'any',
  styleGroups: ['spacing', 'size', 'grid', 'item', 'background', 'visibility', 'position', 'effects'],
  fields: [
    { kind: 'collection', prop: 'collection', label: t('components.collectionList.fields.collection') },
    {
      kind: 'collectionField',
      prop: 'sortBy',
      label: t('components.collectionList.fields.sortBy'),
      system: true,
    },
    {
      kind: 'select',
      prop: 'sortDir',
      label: t('components.collectionList.fields.sortDir'),
      options: [
        { value: 'asc', label: t('components.collectionList.options.asc') },
        { value: 'desc', label: t('components.collectionList.options.desc') },
      ],
    },
    { kind: 'number', prop: 'limit', label: t('components.collectionList.fields.limit'), min: 1, max: 100 },
    {
      kind: 'collectionField',
      prop: 'filterField',
      label: t('components.collectionList.fields.filterField'),
      none: true,
    },
    {
      kind: 'select',
      prop: 'filterOp',
      label: t('components.collectionList.fields.filterOp'),
      options: [
        { value: 'equals', label: t('components.collectionList.options.equals') },
        { value: 'contains', label: t('components.collectionList.options.contains') },
        { value: 'before', label: t('components.collectionList.options.before') },
        { value: 'after', label: t('components.collectionList.options.after') },
        // On a detail page (CO-05): compared with the entry shown, which is left out.
        { value: 'sameAs', label: t('components.collectionList.options.sameAs') },
        { value: 'refersTo', label: t('components.collectionList.options.refersTo') },
      ],
    },
    {
      kind: 'filterValue',
      prop: 'filterValue',
      label: t('components.collectionList.fields.filterValue'),
      field: 'filterField',
    },
  ],
  display: 'grid',
  css: '.ns-collection-list{display:grid;grid-template-columns:minmax(0,1fr)}',
  viewName: 'CollectionList',
});
