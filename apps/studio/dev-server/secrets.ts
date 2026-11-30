// Secrets of the publishing targets (06-publishing.md PU-04, ADR-0029): kept in the system keychain
// by the desktop shell, which the server asks over its own stdin/stdout (one JSON object per line).
// Nothing else reaches this channel: not the page, not the network.
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

export type Secrets = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

type Reply = { id: number; value?: string | null; error?: string };

/** Client of the shell's keychain: requests on `output`, replies on `input`. */
export function stdioSecrets(input: Readable, output: Writable): Secrets {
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
  const ask = (op: 'get' | 'set' | 'delete', key: string, value?: string) =>
    new Promise<string | null>((done, fail) => {
      const id = ++next;
      const timer = setTimeout(() => {
        waiting.delete(id);
        fail(new Error('keychain: no reply'));
      }, 30_000);
      waiting.set(id, (reply) => {
        clearTimeout(timer);
        if (reply.error) fail(new Error(`keychain: ${reply.error}`));
        else done(reply.value ?? null);
      });
      output.write(`${JSON.stringify({ id, op, key, ...(value !== undefined && { value }) })}\n`);
    });
  return {
    get: (key) => ask('get', key),
    set: async (key, value) => void (await ask('set', key, value)),
    delete: async (key) => void (await ask('delete', key)),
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
