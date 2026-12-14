// Settings and access keys of the local MCP server (ADR-0033, MC-01, MC-02): <dataDir>/mcp.json.
// A key is shown once; only its SHA-256 hash is kept. The desktop shell reads `enabled` and `port`
// from the same file at launch (desktop/src-tauri/src/main.rs).
import { createHash, randomBytes } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PERMISSIONS } from '@ns/core';
import { z } from 'zod';
import { CLIENTS } from './clients.ts';

export const DEFAULT_PORT = 47320;
export const KEY_PERMISSIONS = ['read', ...PERMISSIONS] as const;
export type KeyPermission = (typeof KEY_PERMISSIONS)[number];

const keySchema = z.strictObject({
  id: z.string().regex(/^k[a-z0-9]{10}$/),
  name: z.string().trim().min(1).max(80),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  /** First characters of the key, to recognize it in the list. */
  hint: z.string().max(16),
  /** `*`: every project, present and future. */
  projects: z.union([
    z.literal('*'),
    z
      .array(z.string().regex(/^p[a-z0-9]{10}$/))
      .min(1)
      .max(500),
  ]),
  permissions: z.array(z.enum(KEY_PERMISSIONS)).min(1).max(KEY_PERMISSIONS.length),
  policy: z.enum(['apply', 'propose']),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().optional(),
  /** Written by the Studio into this client's configuration (MC-10); revoking takes it out again. */
  client: z.enum(CLIENTS).optional(),
});
export type McpKey = z.infer<typeof keySchema>;

const settingsSchema = z.strictObject({
  enabled: z.boolean(),
  port: z.number().int().min(1024).max(65535),
  keys: z.array(keySchema).max(50),
  /** The user allowed agents to open Chrome in the background to look at the pages (MC-08); absent: no. */
  browser: z.boolean().default(false),
});
export type McpSettings = z.infer<typeof settingsSchema>;

/** What the Studio may set when creating a key. */
export const newKeySchema = keySchema.pick({
  name: true,
  projects: true,
  permissions: true,
  policy: true,
  expiresAt: true,
});
/** What the Studio may set when connecting a client in one click (MC-10). */
export const connectSchema = keySchema.pick({ permissions: true, policy: true });
export const updateSettingsSchema = z
  .strictObject({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535), browser: z.boolean() })
  .partial();

/** A key as shown to the Studio: never its hash. */
export const publicKey = ({ hash: _, ...key }: McpKey) => key;

const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex');
const randomId = () => `k${[...randomBytes(10)].map((b) => (b % 36).toString(36)).join('')}`;

export function createKeyStore(dataDir: string) {
  const file = join(dataDir, 'mcp.json');
  let cache: McpSettings | null = null;

  async function read(): Promise<McpSettings> {
    if (cache) return cache;
    const raw = await readFile(file, 'utf8').catch(() => null);
    const parsed = raw === null ? null : settingsSchema.safeParse(JSON.parse(raw));
    // An unreadable file turns MCP off rather than guessing: keys are never recreated silently.
    cache = parsed?.success ? parsed.data : { enabled: false, port: DEFAULT_PORT, keys: [], browser: false };
    return cache;
  }
  async function write(next: McpSettings) {
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await rename(tmp, file);
    cache = next;
  }

  return {
    read,
    async update(patch: z.infer<typeof updateSettingsSchema>) {
      const current = await read();
      const next = {
        ...current,
        enabled: patch.enabled ?? current.enabled,
        port: patch.port ?? current.port,
        browser: patch.browser ?? current.browser,
      };
      await write(next);
      return next;
    },
    /** Creates a key; the secret is returned here only. */
    async create(input: z.infer<typeof newKeySchema> & Pick<McpKey, 'client'>) {
      const settings = await read();
      const secret = `nsk_${randomBytes(32).toString('base64url')}`;
      const key: McpKey = {
        ...input,
        id: randomId(),
        hash: hashOf(secret),
        hint: secret.slice(0, 10),
        createdAt: new Date().toISOString(),
      };
      await write({ ...settings, keys: [...settings.keys, key] });
      return { key, secret };
    },
    /** Removes the given keys; returns those that existed. */
    async revoke(...ids: string[]) {
      const settings = await read();
      const gone = settings.keys.filter((k) => ids.includes(k.id));
      if (gone.length) await write({ ...settings, keys: settings.keys.filter((k) => !ids.includes(k.id)) });
      return gone;
    },
    /** The key matching an `Authorization: Bearer …` header, if valid and not expired. */
    async authenticate(header: string | undefined, now = new Date()) {
      const secret = /^Bearer\s+(nsk_[A-Za-z0-9_-]{43})$/.exec(header ?? '')?.[1];
      if (!secret) return null;
      const hash = hashOf(secret);
      const key = (await read()).keys.find((k) => k.hash === hash);
      if (!key || (key.expiresAt && new Date(key.expiresAt) <= now)) return null;
      return key;
    },
  };
}
export type KeyStore = ReturnType<typeof createKeyStore>;
