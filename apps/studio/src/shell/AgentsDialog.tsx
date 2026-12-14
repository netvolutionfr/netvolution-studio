import { formatDate, t } from '@ns/core';
import { Copy, KeyRound, Link2, Trash2, Unlink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/index.ts';
import {
  ApiError,
  connectMcpClient,
  createMcpKey,
  listProjects,
  type McpClientId,
  type McpKey,
  type McpStatus,
  mcpStatus,
  type ProjectSummary,
  revokeMcpKey,
  updateMcp,
} from './api.ts';
import { guideUrl } from './LanguageMenu.tsx';

const SERVER = 'netvolution-studio';

/** Permission presets of a key (MC-02); `read` always included. */
const PRESETS = {
  read: ['read'],
  content: ['read', 'content'],
  design: ['read', 'content', 'design', 'structure', 'pages'],
  full: ['read', 'content', 'design', 'structure', 'pages', 'site'],
} as const;
type Preset = keyof typeof PRESETS;
const presetOf = (permissions: string[]) =>
  (Object.keys(PRESETS) as Preset[]).find(
    (p) => PRESETS[p].length === permissions.length && PRESETS[p].every((x) => permissions.includes(x)),
  );

/** Ready-to-paste configurations of the usual MCP clients (MC-02). */
const snippets = (url: string, secret: string) => [
  {
    id: 'claude',
    label: 'Claude Code',
    text: `claude mcp add --transport http ${SERVER} ${url} --header "Authorization: Bearer ${secret}"`,
  },
  {
    id: 'codex',
    label: t('agents.codexConfig'),
    text: `[mcp_servers.${SERVER}]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${secret}" }`,
  },
  {
    id: 'json',
    label: t('agents.otherClients'),
    text: JSON.stringify(
      { mcpServers: { [SERVER]: { type: 'http', url, headers: { Authorization: `Bearer ${secret}` } } } },
      null,
      2,
    ),
  },
];

function CopyButton(props: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      icon={Copy}
      onClick={() =>
        void navigator.clipboard.writeText(props.text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      {done ? t('agents.copied') : props.label}
    </Button>
  );
}

/**
 * AI agents (ADR-0033, MC-01, MC-02): lets an MCP client (Claude Code, Codex…) connect to the Studio
 * on this computer, with access keys shown once.
 */
export function AgentsDialog(props: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [port, setPort] = useState('');
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'all' | 'some'>('all');
  const [chosen, setChosen] = useState<string[]>([]);
  const [expires, setExpires] = useState('');
  const [preset, setPreset] = useState<Preset>('design');
  const [policy, setPolicy] = useState<'apply' | 'propose'>('apply');
  const [created, setCreated] = useState<{ name: string; secret: string } | null>(null);
  const [connectPreset, setConnectPreset] = useState<Preset>('design');
  const [connectPolicy, setConnectPolicy] = useState<'apply' | 'propose'>('apply');
  const [connected, setConnected] = useState<string | null>(null);

  const act = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };
  const show = (next: McpStatus) => {
    setStatus(next);
    setPort(String(next.port));
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads when the dialog opens.
  useEffect(() => {
    if (!props.open) return;
    dialog.current?.showModal();
    setCreated(null);
    setConnected(null);
    void act(async () => {
      show(await mcpStatus());
      setProjects(await listProjects());
    });
  }, [props.open]);

  const create = () =>
    act(async () => {
      const result = await createMcpKey({
        name: name.trim(),
        projects: scope === 'all' ? '*' : chosen,
        permissions: [...PRESETS[preset]],
        policy,
        ...(expires && { expiresAt: new Date(`${expires}T23:59:59`).toISOString() }),
      });
      setCreated({ name: result.key.name, secret: result.secret });
      setName('');
      setChosen([]);
      setExpires('');
      show(await mcpStatus());
    });
  const revoke = (id: string, keyName: string) =>
    confirm(t('agents.revokeConfirm', { name: keyName })) &&
    void act(async () => {
      await revokeMcpKey(id);
      show(await mcpStatus());
    });

  const connect = (client: McpClientId, clientName: string) =>
    act(async () => {
      setConnected(null);
      await connectMcpClient(client, { permissions: [...PRESETS[connectPreset]], policy: connectPolicy });
      setConnected(t('agents.connectedDone', { client: clientName }));
      show(await mcpStatus());
    });
  const disconnect = (id: string, clientName: string) =>
    confirm(t('agents.disconnectConfirm', { client: clientName })) &&
    void act(async () => {
      setConnected(null);
      await revokeMcpKey(id);
      show(await mcpStatus());
    });
  const access = (k: McpKey) =>
    `${t(`agents.access.${presetOf(k.permissions) ?? 'custom'}`)}${
      k.policy === 'propose' && presetOf(k.permissions) !== 'read' ? `, ${t('agents.approval')}` : ''
    }`;

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? id;

  return (
    <dialog
      ref={dialog}
      className="ui-dialog agents-dialog"
      onClose={props.onClose}
      aria-labelledby="agents-title"
    >
      <h2 id="agents-title">{t('agents.title')}</h2>
      <p className="hint">
        {t('agents.intro')}{' '}
        <a href={guideUrl('13-ai-agents/')} target="_blank" rel="noopener">
          {t('agents.learnMore')}
        </a>
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {status && !status.available && <p>{t('agents.unavailable')}</p>}
      {status?.available && (
        <>
          <label className="field-check">
            <input
              type="checkbox"
              checked={status.enabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                // Ticked at once; the server's answer then says whether agents can connect.
                setStatus({ ...status, enabled, active: false, reason: null });
                void act(async () => {
                  try {
                    show(await updateMcp({ enabled }));
                  } catch (error) {
                    show(await mcpStatus());
                    throw error;
                  }
                });
              }}
            />
            {t('agents.enable')}
          </label>
          {status.enabled && (
            <div className="agents-status">
              {status.active ? (
                <p>
                  {t('agents.active')} <code>{status.url}</code>
                </p>
              ) : (
                status.reason && (
                  <p className="field-error" role="status">
                    {status.reason === 'portBusy'
                      ? t('agents.portBusy', { port: status.port })
                      : t('agents.restart', { port: status.port })}
                  </p>
                )
              )}
              {status.desktop && (
                <form
                  className="field"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(async () => show(await updateMcp({ port: Number(port) })));
                  }}
                >
                  <label className="field-label" htmlFor="agents-port">
                    {t('agents.port')}
                  </label>
                  <span className="field-control">
                    <input
                      id="agents-port"
                      type="number"
                      min={1024}
                      max={65535}
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                    />
                    <Button type="submit" size="sm" disabled={Number(port) === status.port}>
                      {t('agents.savePort')}
                    </Button>
                  </span>
                </form>
              )}
              <label className="field-check">
                <input
                  type="checkbox"
                  checked={status.browser}
                  onChange={(e) => {
                    const browser = e.target.checked;
                    setStatus({ ...status, browser });
                    void act(async () => show(await updateMcp({ browser })));
                  }}
                />
                {t('agents.browser')}
              </label>
              <p className="hint">{t('agents.browserHint')}</p>
            </div>
          )}

          {status.enabled && (
            <>
              <h3>{t('agents.clients')}</h3>
              <p className="hint">{t('agents.clientsHint')}</p>
              {connected && <p role="status">{connected}</p>}
              <div className="field-list">
                <label className="field">
                  <span className="field-label">{t('agents.permissions')}</span>
                  <span className="field-control">
                    <select
                      value={connectPreset}
                      onChange={(e) => setConnectPreset(e.target.value as Preset)}
                    >
                      {(Object.keys(PRESETS) as Preset[]).map((p) => (
                        <option key={p} value={p}>
                          {t(`agents.presets.${p}`)}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
                <p className="hint">{t(`agents.presetHints.${connectPreset}`)}</p>
                {connectPreset !== 'read' && (
                  <label className="field">
                    <span className="field-label">{t('agents.policy')}</span>
                    <span className="field-control">
                      <select
                        value={connectPolicy}
                        onChange={(e) => setConnectPolicy(e.target.value as 'apply' | 'propose')}
                      >
                        <option value="apply">{t('agents.policies.apply')}</option>
                        <option value="propose">{t('agents.policies.propose')}</option>
                      </select>
                    </span>
                  </label>
                )}
              </div>
              <ul className="agents-keys agents-clients">
                {status.clients.map((c) => {
                  const key = status.keys.find((k) => k.client === c.id);
                  return (
                    <li key={c.id}>
                      <Link2 aria-hidden="true" size={16} strokeWidth={1.75} />
                      <span className="agents-key">
                        <strong>{c.name}</strong>
                        <span className="hint">
                          {key
                            ? t('agents.connected', { access: access(key) })
                            : !c.detected && t('agents.notDetected')}
                        </span>
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant={key ? 'default' : 'primary'}
                        icon={Link2}
                        disabled={!c.detected}
                        onClick={() => void connect(c.id, c.name)}
                      >
                        {t(key ? 'agents.reconnect' : 'agents.connect')}
                      </Button>
                      {key && (
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          icon={Unlink}
                          onClick={() => disconnect(key.id, c.name)}
                        >
                          {t('agents.disconnect')}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <h3>{t('agents.keys')}</h3>
          {created && (
            <div className="agents-created" role="status">
              <p>
                <strong>{t('agents.createdTitle', { name: created.name })}</strong> {t('agents.createdOnce')}
              </p>
              <p className="agents-secret">
                <code>{created.secret}</code>
                <CopyButton text={created.secret} label={t('agents.copyKey')} />
              </p>
              {snippets(status.url, created.secret).map((s) => (
                <div key={s.id} className="agents-snippet">
                  <div className="agents-snippet-head">
                    <span>{s.label}</span>
                    <CopyButton text={s.text} label={t('agents.copy')} />
                  </div>
                  <pre className="agents-pre">{s.text}</pre>
                </div>
              ))}
            </div>
          )}
          {status.keys.length === 0 ? (
            <p className="hint">{t('agents.noKeys')}</p>
          ) : (
            <ul className="agents-keys">
              {status.keys.map((k) => (
                <li key={k.id}>
                  <KeyRound aria-hidden="true" size={16} strokeWidth={1.75} />
                  <span className="agents-key">
                    <strong>{k.name}</strong>
                    <span className="hint">
                      <code>{k.hint}…</code> · {access(k)} ·{' '}
                      {k.projects === '*' ? t('agents.allProjects') : k.projects.map(projectName).join(', ')}{' '}
                      · {t('agents.createdOn', { date: formatDate(k.createdAt) })}
                      {k.expiresAt && ` · ${t('agents.expiresOn', { date: formatDate(k.expiresAt) })}`}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    icon={Trash2}
                    onClick={() => revoke(k.id, k.name)}
                  >
                    {t('agents.revoke')}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <form
            className="field-list agents-new"
            aria-label={t('agents.newKey')}
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className="field">
              <span className="field-label">{t('agents.keyName')}</span>
              <span className="field-control">
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder={t('agents.keyNamePlaceholder')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </span>
            </label>
            <label className="field">
              <span className="field-label">{t('agents.projects')}</span>
              <span className="field-control">
                <select value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'some')}>
                  <option value="all">{t('agents.allProjects')}</option>
                  <option value="some">{t('agents.someProjects')}</option>
                </select>
              </span>
            </label>
            {scope === 'some' && (
              <fieldset className="agents-projects">
                <legend className="visually-hidden">{t('agents.projects')}</legend>
                {projects.map((p) => (
                  <label key={p.id} className="field-check">
                    <input
                      type="checkbox"
                      checked={chosen.includes(p.id)}
                      onChange={(e) =>
                        setChosen(e.target.checked ? [...chosen, p.id] : chosen.filter((id) => id !== p.id))
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="field">
              <span className="field-label">{t('agents.expires')}</span>
              <span className="field-control">
                <input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
              </span>
            </label>
            <label className="field">
              <span className="field-label">{t('agents.permissions')}</span>
              <span className="field-control">
                <select value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
                  {(Object.keys(PRESETS) as Preset[]).map((p) => (
                    <option key={p} value={p}>
                      {t(`agents.presets.${p}`)}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <p className="hint agents-preset-hint">{t(`agents.presetHints.${preset}`)}</p>
            {preset !== 'read' && (
              <label className="field">
                <span className="field-label">{t('agents.policy')}</span>
                <span className="field-control">
                  <select value={policy} onChange={(e) => setPolicy(e.target.value as 'apply' | 'propose')}>
                    <option value="apply">{t('agents.policies.apply')}</option>
                    <option value="propose">{t('agents.policies.propose')}</option>
                  </select>
                </span>
              </label>
            )}
            <div>
              <Button
                type="submit"
                variant="primary"
                icon={KeyRound}
                disabled={!name.trim() || (scope === 'some' && chosen.length === 0)}
              >
                {t('agents.createKey')}
              </Button>
            </div>
          </form>
        </>
      )}
      <div className="dialog-actions">
        <Button type="button" onClick={() => dialog.current?.close()}>
          {t('agents.close')}
        </Button>
      </div>
    </dialog>
  );
}
