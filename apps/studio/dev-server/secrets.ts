// The desktop shell, which the server asks over its own stdin/stdout (one JSON object per line;
// 06-publishing.md, ADR-0029): the system keychain for the secrets of the publishing targets, and the
// system file dialogs. Nothing else reaches this channel: not the page, not the network.
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

export type Secrets = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

/** System file dialogs of the desktop application; a dialog answers null when the user cancels. */
export type Files = {
  /** "Save as": the path chosen for a new file named `name` by default. */
  save(name: string, filter: string, extensions: string[]): Promise<string | null>;
  /** "Open": the path of an existing file. */
  open(filter: string, extensions: string[]): Promise<string | null>;
  /** Shows the file in the Finder or the Explorer. */
  reveal(path: string): Promise<void>;
};

type Reply = { id: number; value?: string | null; error?: string };

/** Client of the shell: requests on `output`, replies on `input`. */
export function stdioShell(input: Readable, output: Writable): { secrets: Secrets; files: Files } {
  let next = 0;
  const waiting = new Map<number, (reply: Reply) => void>();
  createInterface({ input }).on('line', (line) => {
    try {
      const reply = JSON.parse(line) as Reply;
      waiting.get(reply.id)?.(reply);
      waiting.delete(reply.id);
    } catch {
      // Not a reply: ignored.
    }
  });
  /** One request; a dialog waits for the user, so it has no time limit. */
  const ask = (request: Record<string, unknown>, timeout: number | null = 30_000) =>
    new Promise<string | null>((done, fail) => {
      const id = ++next;
      const timer =
        timeout === null
          ? undefined
          : setTimeout(() => {
              waiting.delete(id);
              fail(new Error('desktop shell: no reply'));
            }, timeout);
      waiting.set(id, (reply) => {
        clearTimeout(timer);
        if (reply.error) fail(new Error(`desktop shell: ${reply.error}`));
        else done(reply.value ?? null);
      });
      output.write(`${JSON.stringify({ id, ...request })}\n`);
    });
  return {
    secrets: {
      get: (key) => ask({ op: 'get', key }),
      set: async (key, value) => void (await ask({ op: 'set', key, value })),
      delete: async (key) => void (await ask({ op: 'delete', key })),
    },
    files: {
      save: (name, filter, extensions) => ask({ op: 'save', name, filter, extensions }, null),
      open: (filter, extensions) => ask({ op: 'open', filter, extensions }, null),
      reveal: async (path) => void (await ask({ op: 'reveal', path })),
    },
  };
}

/** In memory: tests only. */
export function memorySecrets(): Secrets & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return {
    all,
    get: async (key) => all.get(key) ?? null,
    set: async (key, value) => void all.set(key, value),
    delete: async (key) => void all.delete(key),
  };
}
