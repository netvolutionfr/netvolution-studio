// Project events, server → Studio tabs (ADR-0033, MC-06): an open tab follows the changes made by an
// AI agent and its proposals. Each tab says whether it holds unsaved changes: the server then turns an
// agent's batch into a proposal instead of writing under the designer's feet.
import type { IncomingMessage, ServerResponse } from 'node:http';

export type ProjectEvent =
  | { type: 'changed'; by: string; label: string; commands: string[]; version: string }
  | { type: 'proposal'; id: string }
  | { type: 'proposalClosed'; id: string; accepted: boolean }
  /** An agent asked to look at the pages, the browser is not allowed yet (MC-08). */
  | { type: 'browserRequest'; by: string }
  /** An agent changed collection entries (MC-07): the Studio reads them again. */
  | { type: 'entries'; by: string; label: string };

type Client = { res: ServerResponse; dirty: boolean };
const PING = 25_000;

export function createEvents() {
  const projects = new Map<string, Map<string, Client>>();

  return {
    /** `GET /api/projects/:id/events?client=…`: a Server-Sent Events stream. */
    subscribe(projectId: string, clientId: string, req: IncomingMessage, res: ServerResponse) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).flushHeaders();
      const clients = projects.get(projectId) ?? new Map<string, Client>();
      projects.set(projectId, clients);
      clients.set(clientId, { res, dirty: false });
      const ping = setInterval(() => res.write(': ping\n\n'), PING);
      req.on('close', () => {
        clearInterval(ping);
        clients.delete(clientId);
        if (!clients.size) projects.delete(projectId);
      });
    },
    /** A tab reports whether it holds unsaved changes. */
    presence(projectId: string, clientId: string, dirty: boolean) {
      const client = projects.get(projectId)?.get(clientId);
      if (client) client.dirty = dirty;
      return !!client;
    },
    /** Some open tab of the project holds unsaved changes. */
    dirty: (projectId: string) => [...(projects.get(projectId)?.values() ?? [])].some((c) => c.dirty),
    /** Some tab shows the project. */
    open: (projectId: string) => (projects.get(projectId)?.size ?? 0) > 0,
    emit(projectId: string, event: ProjectEvent) {
      for (const { res } of projects.get(projectId)?.values() ?? [])
        res.write(`data: ${JSON.stringify(event)}\n\n`);
    },
  };
}
export type Events = ReturnType<typeof createEvents>;
