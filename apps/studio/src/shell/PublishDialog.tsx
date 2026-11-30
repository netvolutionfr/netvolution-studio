import { t, tm } from '@ns/core';
import { CircleAlert, ShieldAlert, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/index.ts';
import {
  ApiError,
  buildState,
  deleteTarget,
  exportAstro,
  type HostCheck,
  listTargets,
  type PublishJob,
  type PublishPlan,
  pickKeyFile,
  planPublish,
  publishState,
  type SftpTarget,
  saveTarget,
  startPublish,
  testTarget,
} from './api.ts';
import { useEditor, useStore } from './store.ts';

const EMPTY: SftpTarget = { name: '', host: '', port: 22, username: '', auth: 'password', remotePath: 'www' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Publishing by SFTP (06-publishing.md PU-05, PU-07), desktop application only: the server targets of
 * the project, their test, then export, static build, plan and upload. Always started by the user.
 */
export function PublishDialog(props: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const id = useEditor((s) => s.doc.id);
  const siteUrl = useEditor((s) => s.doc.settings.siteUrl);
  const dialog = useRef<HTMLDialogElement>(null);
  const [targets, setTargets] = useState<SftpTarget[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [draft, setDraft] = useState<SftpTarget | null>(null);
  const [secret, setSecret] = useState('');
  const [host, setHost] = useState<HostCheck | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<{ plan: PublishPlan; name: string } | null>(null);
  const [remove, setRemove] = useState(false);
  const [job, setJob] = useState<PublishJob | null>(null);
  const target = targets.find((x) => x.id === selected);

  const load = async () => {
    const list = await listTargets(id);
    setTargets(list);
    setSelected((s) => (list.some((x) => x.id === s) ? s : (list[0]?.id ?? '')));
    if (!list.length) setDraft({ ...EMPTY });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloads when the dialog opens, not on each render.
  useEffect(() => {
    if (!props.open) return;
    dialog.current?.showModal();
    setError(null);
    setStatus(null);
    setHost(null);
    setPlan(null);
    setJob((j) => (j?.state === 'publishing' ? j : null));
    load().catch((e: Error) => setError(e.message));
  }, [props.open, id]);

  // Follows the upload until it ends.
  useEffect(() => {
    if (job?.state !== 'publishing') return;
    const timer = setTimeout(() => {
      publishState(job.id)
        .then(setJob)
        .catch((e: Error) => setError(e.message));
    }, 500);
    return () => clearTimeout(timer);
  }, [job]);

  /** Runs an action, showing its error; a server identity to accept stops it. */
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = () =>
    act(async () => {
      if (!draft) return;
      const saved = await saveTarget(id, draft, secret ? secret : undefined);
      setSecret('');
      setDraft(null);
      await load();
      setSelected(saved.id ?? '');
      setHost(null);
    });

  const check = (answer: HostCheck) => {
    setHost(answer.state === 'ok' ? null : answer);
    return answer.state === 'ok';
  };

  const test = () =>
    act(async () => {
      if (!target?.id) return;
      const answer = await testTarget(id, target.id);
      if (check(answer) && answer.state === 'ok') setStatus(t('publish.testOk', { path: answer.path ?? '' }));
    });

  const accept = () =>
    act(async () => {
      if (!target || host?.state === 'ok' || !host) return;
      await saveTarget(id, { ...target, hostKey: host.hostKey });
      setHost(null);
      await load();
      setStatus(t('publish.accepted'));
    });

  /** Export, static build, then what would be sent. */
  const prepare = () =>
    act(async () => {
      if (!target?.id) return;
      setPlan(null);
      setJob(null);
      store.commit();
      setStatus(t('publish.building'));
      const exported = await exportAstro(store.getState().doc, true);
      let build = exported.build;
      while (build?.state === 'building') {
        await wait(1000);
        build = await buildState(build.id);
      }
      if (build?.state !== 'done' || !build.staticDownload)
        throw new Error(`${t('export.buildFailed')} ${build?.log.slice(-3).join(' ') ?? ''}`);
      setStatus(t('publish.comparing'));
      const answer = await planPublish(id, target.id, build.staticDownload);
      setStatus(null);
      if (check(answer) && answer.state === 'ok' && answer.plan) {
        setPlan({ plan: answer.plan, name: build.staticDownload });
        setRemove(false);
      }
    });

  const send = () =>
    act(async () => {
      if (!target?.id || !plan) return;
      setJob(await startPublish(id, target.id, plan.name, remove));
      setPlan(null);
    });

  const field = (key: keyof SftpTarget, label: string, type = 'text') =>
    draft && (
      <label className="field">
        <span className="field-label">{label}</span>
        <span className="field-control">
          <input
            type={type}
            value={String(draft[key] ?? '')}
            onChange={(e) =>
              setDraft({ ...draft, [key]: type === 'number' ? Number(e.target.value) : e.target.value })
            }
          />
        </span>
      </label>
    );
  const publishing = job?.state === 'publishing';

  return (
    <dialog
      ref={dialog}
      className="ui-dialog publish-dialog"
      onClose={props.onClose}
      aria-labelledby="publish-title"
    >
      <h2 id="publish-title">{t('publish.title')}</h2>
      <p className="hint">{t('publish.intro')}</p>

      {draft ? (
        <div className="field-list">
          {field('name', t('publish.name'))}
          {field('host', t('publish.host'))}
          {field('port', t('publish.port'), 'number')}
          {field('username', t('publish.username'))}
          <label className="field">
            <span className="field-label">{t('publish.auth')}</span>
            <span className="field-control">
              <select
                aria-label={t('publish.auth')}
                value={draft.auth}
                onChange={(e) => setDraft({ ...draft, auth: e.target.value as SftpTarget['auth'] })}
              >
                <option value="password">{t('publish.authPassword')}</option>
                <option value="key">{t('publish.authKey')}</option>
              </select>
            </span>
          </label>
          {draft.auth === 'key' && (
            <label className="field">
              <span className="field-label">{t('publish.keyPath')}</span>
              <span className="field-control">
                <input
                  type="text"
                  value={draft.keyPath ?? ''}
                  onChange={(e) => setDraft({ ...draft, keyPath: e.target.value })}
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    void act(async () => {
                      const path = await pickKeyFile();
                      if (path) setDraft((d) => d && { ...d, keyPath: path });
                    })
                  }
                >
                  {t('publish.chooseKey')}
                </Button>
              </span>
            </label>
          )}
          <label className="field">
            <span className="field-label">
              {draft.auth === 'key' ? t('publish.passphrase') : t('publish.password')}
            </span>
            <span className="field-control">
              <input
                type="password"
                autoComplete="off"
                value={secret}
                placeholder={draft.secret ? t('publish.secretSaved') : ''}
                onChange={(e) => setSecret(e.target.value)}
              />
            </span>
          </label>
          {field('remotePath', t('publish.remotePath'))}
          <p className="hint">{t('publish.secretHint')}</p>
          <div className="dialog-actions">
            {targets.length > 0 && (
              <Button type="button" onClick={() => setDraft(null)}>
                {t('publish.cancelEdit')}
              </Button>
            )}
            <Button type="button" variant="primary" disabled={busy} onClick={() => void saveDraft()}>
              {t('publish.saveTarget')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="publish-target">
          <label className="field">
            <span className="field-label">{t('publish.server')}</span>
            <span className="field-control">
              <select
                aria-label={t('publish.server')}
                value={selected}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setHost(null);
                  setPlan(null);
                }}
              >
                {targets.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} — {x.username}@{x.host}:{x.remotePath}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <div className="publish-actions">
            <Button type="button" size="sm" disabled={busy} onClick={() => target && setDraft({ ...target })}>
              {t('publish.edit')}
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => setDraft({ ...EMPTY })}>
              {t('publish.add')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() =>
                target?.id &&
                confirm(t('publish.deleteConfirm', { name: target.name })) &&
                void act(async () => {
                  await deleteTarget(id, target.id as string);
                  await load();
                })
              }
            >
              {t('publish.delete')}
            </Button>
            <Button type="button" size="sm" disabled={busy || publishing} onClick={() => void test()}>
              {t('publish.test')}
            </Button>
          </div>
        </div>
      )}

      {host && host.state !== 'ok' && (
        <div
          className={host.state === 'changedHost' ? 'field-error publish-host' : 'publish-host'}
          role="alert"
        >
          <p>
            <ShieldAlert aria-hidden="true" size={16} />{' '}
            {host.state === 'changedHost' ? t('publish.hostChanged') : t('publish.hostUnknown')}
          </p>
          <code>{host.hostKey}</code>
          <Button type="button" size="sm" disabled={busy} onClick={() => void accept()}>
            {t('publish.accept')}
          </Button>
        </div>
      )}

      {!draft && target && (
        <>
          {!siteUrl && (
            <p className="hint">
              <CircleAlert aria-hidden="true" size={14} /> {t('publish.noSiteUrl')}
            </p>
          )}
          {plan && (
            <div className="publish-plan" role="status">
              <p>
                {t('publish.plan', {
                  upload: plan.plan.upload.length,
                  unchanged: plan.plan.unchanged,
                  server: `${target.host}:${target.remotePath}`,
                })}
              </p>
              {plan.plan.removed.length > 0 && (
                <>
                  <label className="field-check">
                    <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
                    {t('publish.remove', { count: plan.plan.removed.length })}
                  </label>
                  <ul className="publish-removed">
                    {plan.plan.removed.slice(0, 20).map((f) => (
                      <li key={f}>
                        <code>{f}</code>
                      </li>
                    ))}
                    {plan.plan.removed.length > 20 && <li>…</li>}
                  </ul>
                </>
              )}
            </div>
          )}
          {job && (
            <p role="status">
              {job.state === 'publishing' &&
                t('publish.progress', { files: job.progress?.files ?? 0, total: job.progress?.total ?? 0 })}
              {job.state === 'done' &&
                t('publish.done', {
                  files: job.progress?.files ?? 0,
                  unchanged: job.progress?.unchanged ?? 0,
                  removed: job.progress?.removed ?? 0,
                })}
              {job.state === 'cancelled' && t('publish.cancelled')}
            </p>
          )}
          {job?.state === 'failed' && job.error && (
            <p className="field-error" role="alert">
              {tm(job.error)}
            </p>
          )}
        </>
      )}
      {status && <p role="status">{status}</p>}
      {error && (
        <p className="field-error" role="alert">
          {t('export.failed', { message: error })}
        </p>
      )}

      <div className="dialog-actions">
        <Button type="button" onClick={() => dialog.current?.close()}>
          {t('export.close')}
        </Button>
        {publishing && job && (
          <Button type="button" onClick={() => void publishState(job.id, true).then(setJob)}>
            {t('publish.cancel')}
          </Button>
        )}
        {!draft && target && !plan && (
          <Button
            type="button"
            variant="primary"
            disabled={busy || publishing}
            onClick={() => void prepare()}
          >
            {t('publish.prepare')}
          </Button>
        )}
        {!draft && plan && (
          <Button
            type="button"
            variant="primary"
            icon={UploadCloud}
            disabled={busy}
            onClick={() => void send()}
          >
            {t('publish.send')}
          </Button>
        )}
      </div>
    </dialog>
  );
}
