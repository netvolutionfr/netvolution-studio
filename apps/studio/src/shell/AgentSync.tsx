import { registry } from '@ns/components';
import { loadSite, t } from '@ns/core';
import { Bot, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, IconButton } from '../ui/index.ts';
import {
  type AgentProposal,
  ApiError,
  decideProposal,
  getProject,
  listProposals,
  type ProjectEvent,
  projectEvents,
  reportPresence,
  updateMcp,
} from './api.ts';
import { AGENT_ENTRIES, ENTRIES_CHANGED } from './entries.ts';
import { getSession, save, setSession } from './persistence.ts';
import { ReviewDialog } from './Review.tsx';
import { useEditor, useStore } from './store.ts';

/**
 * The open project and the AI agents (ADR-0033, MC-06). The tab follows the changes an agent applies
 * (one history entry each, undoable), tells the server whether it holds unsaved changes, and shows the
 * agents' proposals for the designer to accept or refuse.
 */
export function AgentSync() {
  const store = useStore();
  const id = useEditor((s) => s.doc.id);
  const dirty = useEditor((s) => s.dirty);
  const [client] = useState(() => crypto.randomUUID().replace(/-/g, '').slice(0, 16));
  const [proposals, setProposals] = useState<AgentProposal[]>([]);
  const [reviewing, setReviewing] = useState<AgentProposal | null>(null);
  const accepted = useRef(false);
  /** An agent asked to look at the pages, not allowed yet (MC-08): its name. */
  const [asking, setAsking] = useState<string | null>(null);

  const refresh = useCallback(() => listProposals(id).then(setProposals, () => undefined), [id]);

  /** An agent changed the saved site: taken as one history entry when nothing here is unsaved. */
  const follow = useCallback(
    async (event: Extract<ProjectEvent, { type: 'changed' }>) => {
      if (event.version === getSession().etag) return;
      if (store.getState().dirty) {
        setSession({ error: { message: t('agents.changedWhileEditing', { by: event.by }), conflict: true } });
        return;
      }
      const { doc, etag } = await getProject(id);
      const result = loadSite(doc, registry);
      if (!result.ok) return;
      store.adopt(result.doc, event.label, event.commands);
      setSession({ etag, error: null, notice: t('agents.changed', { label: event.label }) });
    },
    [id, store],
  );

  useEffect(() => {
    const source = projectEvents(id, client);
    // Also after an automatic reconnection: the server forgets a tab whose stream closed.
    source.onopen = () => {
      void reportPresence(id, client, store.getState().dirty);
      void refresh();
    };
    source.onmessage = (e: MessageEvent<string>) => {
      const event = JSON.parse(e.data) as ProjectEvent;
      if (event.type === 'changed') void follow(event).catch(() => undefined);
      else if (event.type === 'browserRequest') setAsking(event.by);
      else if (event.type === 'entries') {
        window.dispatchEvent(new Event(AGENT_ENTRIES));
        window.dispatchEvent(new Event(ENTRIES_CHANGED));
        setSession({ notice: t('agents.entriesChanged', { label: event.label }) });
        void refresh();
      } else void refresh();
    };
    return () => source.close();
  }, [id, client, store, follow, refresh]);

  useEffect(() => void reportPresence(id, client, dirty), [id, client, dirty]);

  const decide = async (proposal: AgentProposal, accept: boolean) => {
    try {
      // An accepted batch applies to the saved site: this tab's changes are saved first.
      if (accept && store.getState().dirty) {
        await save(store);
        if (getSession().error) return;
        await reportPresence(id, client, false);
      }
      const result = await decideProposal(id, proposal.id, accept);
      if (result.state === 'failed')
        setSession({
          error: { message: t('agents.proposalFailed', { error: result.error ?? '' }), conflict: false },
        });
    } catch (e) {
      setSession({ error: { message: e instanceof ApiError ? e.message : String(e), conflict: false } });
    }
    void refresh();
  };

  const next = proposals.find((p) => p.id !== reviewing?.id);
  return (
    <>
      {asking && (
        <div className="toasts toasts-agents">
          <div className="toast" role="status">
            <Bot aria-hidden="true" size={16} />
            <span className="toast-text">{t('agents.browserRequest', { by: asking })}</span>
            <Button
              size="sm"
              onClick={() => {
                setAsking(null);
                updateMcp({ browser: true }).catch((e: unknown) =>
                  setSession({ error: { message: String(e), conflict: false } }),
                );
              }}
            >
              {t('agents.allow')}
            </Button>
            <IconButton
              size="sm"
              variant="ghost"
              icon={X}
              label={t('agents.close')}
              onClick={() => setAsking(null)}
            />
          </div>
        </div>
      )}
      {next && !reviewing && (
        <div className="toasts toasts-agents">
          <div className="toast" role="status">
            <Bot aria-hidden="true" size={16} />
            <span className="toast-text">
              {t('agents.proposes', { by: next.by, label: next.label })}
              {proposals.length > 1 && ` (${t('agents.morePending', { count: proposals.length - 1 })})`}
            </span>
            <Button
              size="sm"
              onClick={() => {
                accepted.current = false;
                setReviewing(next);
              }}
            >
              {t('agents.review')}
            </Button>
          </div>
        </div>
      )}
      {reviewing && (
        <ReviewDialog
          title={t('agents.proposalTitle', { by: reviewing.by })}
          notice={[reviewing.label, ...reviewing.reasons.map((r) => t(`agents.reasons.${r}`))].join(' · ')}
          lines={reviewing.lines}
          acceptLabel={dirty ? t('agents.saveAndAccept') : t('agents.accept')}
          onAccept={() => {
            accepted.current = true;
            void decide(reviewing, true);
          }}
          onClose={() => {
            if (!accepted.current) void decide(reviewing, false);
            setReviewing(null);
          }}
        />
      )}
    </>
  );
}
