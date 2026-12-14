import type { Entry, Site } from '@ns/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { listEntries } from './api.ts';

/** Event sent after an entry is saved, deleted or restored: their readers load them again. */
export const ENTRIES_CHANGED = 'ns:entries';
/** Event sent when an AI agent changed entries (MC-07): the entry lists load them again. */
export const AGENT_ENTRIES = 'ns:agent-entries';

/** Entries of the site's collections (drafts included), read from the server (CO-06). */
export function useEntries(projectId: string, saved: Site['collections']) {
  const [entries, setEntries] = useState<Record<string, Entry[]>>({});
  // Saved collections only: the server knows the others once the project is saved.
  const ids = (saved ?? []).map((c) => c.id).join(',');
  useEffect(() => {
    let live = true;
    const load = async () => {
      const list = await Promise.all(
        ids
          .split(',')
          .filter(Boolean)
          .map(async (c) => [c, await listEntries(projectId, c).catch(() => [])]),
      );
      if (live) setEntries(Object.fromEntries(list));
    };
    void load();
    window.addEventListener(ENTRIES_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(ENTRIES_CHANGED, load);
    };
  }, [projectId, ids]);
  return entries;
}

/** Ready entries only: what the published site and the canvas show. */
export const readyOnly = (entries: Record<string, Entry[]>) =>
  Object.fromEntries(
    Object.entries(entries).map(([c, list]) => [c, list.filter((e) => e.status === 'ready')]),
  );

/** Entry shown in the canvas by each detail page (document bar), outside the document and the history. */
let shown: Record<string, string> = {};
const listeners = new Set<() => void>();
export const setShownEntry = (pageId: string, entryId: string) => {
  shown = { ...shown, [pageId]: entryId };
  for (const l of listeners) l();
};
export const getShownEntry = (pageId: string): string | undefined => shown[pageId];
export const useShownEntry = (pageId: string) =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown[pageId],
  );
