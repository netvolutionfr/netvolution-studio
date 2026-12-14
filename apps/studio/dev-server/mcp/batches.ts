// Writing through MCP (ADR-0033, MC-03, MC-05, MC-06): an agent's batch goes through `runBatch` like
// any other, on the saved site. It is applied at once, or becomes a proposal the designer accepts or
// refuses in the Studio. Proposals and undo points live in memory while the server runs.
import { randomBytes } from 'node:crypto';
import { registry } from '@ns/components/definitions';
import {
  type Call,
  type CommandName,
  commandCatalog,
  type Message,
  newNodeId,
  PERMISSIONS,
  type Permission,
  runBatch,
  type Site,
  summarize,
  tm,
} from '@ns/core';
import type { Events } from '../events.ts';
import type { McpKey } from './keys.ts';
import { ToolError } from './tools.ts';

/** Not offered to agents: adding a media file needs an upload (batch MCP-D). */
const EXCLUDED = new Set<string>(['addAsset']);
/** Always a proposal, whatever the key (MC-03). */
const ALWAYS_PROPOSED = new Set<string>([
  'removePage',
  'removeLayout',
  'removeSymbol',
  'removeCollection',
  'removeAsset',
  'removeMenu',
  'setRedirects',
]);
const MANY_REMOVALS = 20;
const UNDO_POINTS = 50;
const PROPOSALS = 200;

export const MCP_COMMANDS = commandCatalog().filter((c) => !EXCLUDED.has(c.name));
export type Reason = 'policy' | 'removal' | 'manyRemovals' | 'unsavedChanges';
const REASONS: Record<Reason, string> = {
  policy: 'the access key asks for approval of every change',
  removal:
    'it removes a page, a layout, a component, a collection, a collection entry, a menu, a media or changes redirects',
  manyRemovals: `it removes more than ${MANY_REMOVALS} elements`,
  unsavedChanges: 'the project has unsaved changes open in the Studio',
};

export type Proposal = {
  id: string;
  projectId: string;
  by: string;
  label: string;
  calls: Call[];
  permissions: Permission[];
  /** Built by the server (MC-07): its commands are not limited to those offered to agents. */
  internal?: boolean;
  reasons: Reason[];
  /** The changes, as computed when proposed; translated on display (ADR-0024). */
  lines: Message[];
  createdAt: string;
  /** Not a batch (removing a collection entry, MC-07): run when accepted; throws `ToolError` if it fails. */
  action?: () => Promise<void>;
  state: 'pending' | 'accepted' | 'refused' | 'failed';
  result?: { version: string; batchId: string; created: string[] };
  error?: string;
};

export type ProjectStore = {
  /** Throws `ToolError` for a missing project. */
  read(id: string): Promise<{ site: Site; version: string }>;
  write(id: string, site: Site): Promise<string>;
};

const randomId = (prefix: string) =>
  `${prefix}${[...randomBytes(10)].map((b) => (b % 36).toString(36)).join('')}`;
const writePermissions = (key: Pick<McpKey, 'permissions'>) =>
  key.permissions.filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p));
const english = (m: Message) => tm(m, 'en');

export function createBatches(store: ProjectStore, events: Events) {
  const ctx = { registry, newId: newNodeId };
  const proposals = new Map<string, Proposal>();
  /** Undo points of applied batches: the site before, and the version the batch produced. */
  const undo = new Map<string, { projectId: string; before: Site; after: string; label: string }>();
  const locks = new Map<string, Promise<unknown>>();
  /** One write at a time per project (agents and proposals; Studio saves use the ETag). */
  const locked = <T>(projectId: string, work: () => Promise<T>): Promise<T> => {
    const run = (locks.get(projectId) ?? Promise.resolve()).then(work, work);
    locks.set(
      projectId,
      run.catch(() => undefined),
    );
    return run;
  };
  const keep = <V>(map: Map<string, V>, id: string, value: V, max: number) => {
    map.set(id, value);
    for (const old of map.keys()) {
      if (map.size <= max) break;
      map.delete(old);
    }
  };

  /** Checks a batch on the saved site; an invalid one throws a `ToolError` naming the call. */
  function check(site: Site, calls: Call[], permissions: Permission[], internal = false) {
    for (const [index, call] of calls.entries())
      if (!internal && EXCLUDED.has(call.name))
        throw new ToolError(`Call ${index + 1} (${call.name}): not available to agents.`);
    const result = runBatch(site, calls, ctx, new Set(permissions));
    if (!result.ok)
      throw new ToolError(
        `Refused, nothing changed. ${english(result.error.message)} Fix call ${result.index + 1} and send the whole batch again.`,
      );
    return result;
  }
  const report = (result: ReturnType<typeof check>) => ({
    created: result.results.flatMap((r) => r.created ?? []),
    notices: result.results.flatMap((r) => (r.notice ? [english(r.notice)] : [])),
    changes: summarize(result.diff).slice(0, 100).map(english),
  });

  async function write(
    projectId: string,
    before: Site,
    after: Site,
    by: string,
    label: string,
    commands: string[],
  ) {
    const version = await store.write(projectId, after);
    const batchId = randomId('b');
    keep(undo, batchId, { projectId, before, after: version, label }, UNDO_POINTS);
    events.emit(projectId, { type: 'changed', by, label: `${by}: ${label}`, commands, version });
    return { version, batchId };
  }

  return {
    read: (projectId: string) => store.read(projectId),
    /** The site with a batch applied, not saved (render and measure before applying, MC-08). */
    simulate: async (projectId: string, calls: Call[], key: McpKey) => {
      const { site, version } = await store.read(projectId);
      return { site: check(site, calls, writePermissions(key)).site, version };
    },

    preview: async (projectId: string, calls: Call[], key: McpKey) => {
      const { site, version } = await store.read(projectId);
      return { version, ...report(check(site, calls, writePermissions(key))) };
    },

    /** `internal`: a batch the server builds itself (`addAsset` after a media import). */
    apply: (
      projectId: string,
      calls: Call[],
      label: string,
      key: McpKey,
      baseVersion?: string,
      internal = false,
    ) =>
      locked(projectId, async () => {
        const { site, version } = await store.read(projectId);
        if (baseVersion && baseVersion !== version)
          throw new ToolError(
            `The site changed since version ${baseVersion} (now ${version}): read it again, then send the batch again.`,
          );
        const permissions = writePermissions(key);
        const result = check(site, calls, permissions, internal);
        const reasons: Reason[] = [];
        if (key.policy === 'propose') reasons.push('policy');
        if (calls.some((c) => ALWAYS_PROPOSED.has(c.name))) reasons.push('removal');
        if (result.diff.removed.length > MANY_REMOVALS) reasons.push('manyRemovals');
        if (events.dirty(projectId)) reasons.push('unsavedChanges');

        if (reasons.length) {
          const proposal: Proposal = {
            id: randomId('r'),
            projectId,
            by: key.name,
            label,
            calls,
            permissions,
            ...(internal && { internal }),
            reasons,
            lines: summarize(result.diff),
            createdAt: new Date().toISOString(),
            state: 'pending',
          };
          keep(proposals, proposal.id, proposal, PROPOSALS);
          events.emit(projectId, { type: 'proposal', id: proposal.id });
          return {
            status: 'proposed',
            proposalId: proposal.id,
            why: reasons.map((r) => REASONS[r]),
            next: events.open(projectId)
              ? 'The designer reviews it in the Studio. Call get_proposal to learn the outcome; do not send it again.'
              : 'The Studio does not show this project now: the designer will see the proposal when opening it. Call get_proposal later.',
            ...report(result),
          };
        }
        const written = await write(
          projectId,
          site,
          result.site,
          key.name,
          label,
          calls.map((c) => c.name),
        );
        return { status: 'applied', ...written, ...report(result) };
      }),

    revert: (projectId: string, batchId: string, key: McpKey) =>
      locked(projectId, async () => {
        const point = undo.get(batchId);
        if (!point || point.projectId !== projectId)
          throw new ToolError(
            `No undo point "${batchId}" for this project (they are kept while the Studio runs).`,
          );
        const { site, version } = await store.read(projectId);
        if (version !== point.after)
          throw new ToolError(
            'The site changed after this batch: undoing it would lose those changes. Read the site and send a batch that restores what you need.',
          );
        if (events.dirty(projectId))
          throw new ToolError(
            'The project has unsaved changes open in the Studio: ask the designer to save, then retry.',
          );
        undo.delete(batchId);
        const written = await write(projectId, site, point.before, key.name, `Undo: ${point.label}`, []);
        return { status: 'reverted', version: written.version };
      }),

    proposal(id: string, reaches: (projectId: string) => boolean) {
      const p = proposals.get(id);
      if (!p || !reaches(p.projectId)) throw new ToolError(`No proposal "${id}".`);
      return {
        id: p.id,
        project: p.projectId,
        state: p.state,
        ...(p.result && p.result),
        ...(p.error && { error: p.error }),
      };
    },

    /** A change outside the site document that always waits for the designer (MC-07). */
    proposeAction(
      projectId: string,
      key: McpKey,
      label: string,
      lines: Message[],
      action: () => Promise<void>,
    ) {
      const proposal: Proposal = {
        id: randomId('r'),
        projectId,
        by: key.name,
        label,
        calls: [],
        permissions: [],
        reasons: ['removal'],
        lines,
        createdAt: new Date().toISOString(),
        action,
        state: 'pending',
      };
      keep(proposals, proposal.id, proposal, PROPOSALS);
      events.emit(projectId, { type: 'proposal', id: proposal.id });
      return {
        status: 'proposed',
        proposalId: proposal.id,
        why: [REASONS.removal],
        next: 'The designer reviews it in the Studio. Call get_proposal to learn the outcome; do not send it again.',
      };
    },

    /** Pending proposals of a project, for the Studio. */
    pending: (projectId: string) =>
      [...proposals.values()]
        .filter((p) => p.projectId === projectId && p.state === 'pending')
        .map(({ calls: _, permissions: __, action: ___, ...p }) => p),

    /** The designer's decision, from the Studio; an accepted batch is checked again on the current site. */
    decide: (projectId: string, id: string, accept: boolean) =>
      locked(projectId, async () => {
        const p = proposals.get(id);
        if (!p || p.projectId !== projectId || p.state !== 'pending') return null;
        if (!accept) {
          p.state = 'refused';
          events.emit(projectId, { type: 'proposalClosed', id, accepted: false });
          return p;
        }
        const { site } = await store.read(projectId);
        try {
          if (p.action) {
            await p.action();
            p.state = 'accepted';
            events.emit(projectId, { type: 'entries', by: p.by, label: `${p.by}: ${p.label}` });
            events.emit(projectId, { type: 'proposalClosed', id, accepted: true });
            return p;
          }
          const result = check(site, p.calls, p.permissions, p.internal);
          const written = await write(
            projectId,
            site,
            result.site,
            p.by,
            p.label,
            p.calls.map((c) => c.name),
          );
          p.state = 'accepted';
          p.result = { ...written, created: result.results.flatMap((r) => r.created ?? []) };
        } catch (e) {
          if (!(e instanceof ToolError)) throw e;
          p.state = 'failed';
          p.error = e.message;
        }
        events.emit(projectId, { type: 'proposalClosed', id, accepted: p.state === 'accepted' });
        return p;
      }),
  };
}
export type Batches = ReturnType<typeof createBatches>;

/** Description of a command for an agent: what it does, its permission, its parameters (JSON Schema). */
export const describeCommand = (name: string) => {
  const c = MCP_COMMANDS.find((t) => t.name === name);
  if (!c)
    throw new ToolError(`Unknown command "${name}". Call describe_command without a name to list them.`);
  return {
    name: c.name,
    description: c.description,
    permission: c.permission,
    alwaysProposed: ALWAYS_PROPOSED.has(c.name),
    params: c.inputSchema,
  };
};
export const commandList = (permissions: readonly string[]) =>
  MCP_COMMANDS.filter((c) => permissions.includes(c.permission)).map((c) => ({
    name: c.name as CommandName,
    description: c.description,
    permission: c.permission,
  }));
