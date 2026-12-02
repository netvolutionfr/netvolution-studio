import type { ReactNode } from 'react';

export type CollectionListProps = {
  /** Numbered pages of a paginated list: the page shown and the address of each one. */
  pagination: { current: number; pages: string[] } | null;
  labels: { nav: string; previous: string; next: string };
};

/**
 * The repeated item templates are its children: the list itself is only the grid around them,
 * followed by the navigation between its pages when it is paginated.
 */
export default function CollectionList(p: {
  className: string;
  props: CollectionListProps;
  children?: ReactNode;
}) {
  const { pagination, labels } = p.props;
  const grid = <div className={`ns-collection-list ${p.className}`}>{p.children}</div>;
  if (!pagination) return grid;
  const { current, pages } = pagination;
  return (
    <>
      {grid}
      <nav className="ns-pagination" aria-label={labels.nav}>
        {current > 1 && (
          <a href={pages[current - 2]} rel="prev">
            {labels.previous}
          </a>
        )}
        {pages.map((href, i) => (
          <a key={href} href={href} aria-current={i + 1 === current ? 'page' : undefined}>
            {i + 1}
          </a>
        ))}
        {current < pages.length && (
          <a href={pages[current]} rel="next">
            {labels.next}
          </a>
        )}
      </nav>
    </>
  );
}
