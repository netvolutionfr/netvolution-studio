import type { ReactNode } from 'react';

export type CollectionListProps = Record<string, unknown>;

/** The repeated item templates are its children: the list itself is only the grid around them. */
export default function CollectionList(p: {
  className: string;
  props: CollectionListProps;
  children?: ReactNode;
}) {
  return <div className={`ns-collection-list ${p.className}`}>{p.children}</div>;
}
