import { registry } from '@ns/components';
import { type Check, checkSite, t, tm } from '@ns/core';
import { CircleAlert, Code, Download, FolderOpen, PackageOpen, Save, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/index.ts';
import {
  ApiError,
  type BuildJob,
  buildState,
  desktopFiles,
  type ExportResult,
  exportAstro,
  listEntries,
  listMediaSizes,
  revealFile,
  saveExport,
} from './api.ts';
import { useEditor, useStore } from './store.ts';

/**
 * Pre-export checks (SB-11) then export (SB-10); errors block, warnings are listed, and the server runs
 * the same checks again. Two uses:
 * - `site`: the finished site as a ZIP, for anyone (static build in the background, PU-01, PU-03);
 * - `sources`: the Astro project, for a developer who takes the site over.
 */
export function ExportDialog(props: { open: boolean; mode: 'site' | 'sources'; onClose: () => void }) {
  const store = useStore();
  const doc = useEditor((s) => s.doc);
  const dialog = useRef<HTMLDialogElement>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<BuildJob | null>(null);
  const site = props.mode === 'site';
  // Desktop application: saved with the system dialog, where the user chooses (ADR-0029).
  const [desktop, setDesktop] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    desktopFiles().then(setDesktop, () => setDesktop(false));
  }, []);
  const save = async (name: string) => {
    setError(null);
    try {
      const path = await saveExport(name);
      if (path) setSaved(path);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const building = job?.state === 'building';

  // Follows the static build until it ends.
  useEffect(() => {
    if (job?.state !== 'building') return;
    const timer = setTimeout(() => {
      buildState(job.id)
        .then(setJob)
        .catch((e) => setError(String(e)));
    }, 1000);
    return () => clearTimeout(timer);
  }, [job]);

  useEffect(() => {
    if (!props.open) return;
    dialog.current?.showModal();
    setResult(null);
    setError(null);
    setSaved(null);
    setChecks(null);
    setJob((j) => (j?.state === 'building' ? j : null));
    store.commit();
    // Entries of the saved collections, drafts included: links to entries and their addresses (CO-05).
    const collections = store.getState().savedDoc.collections ?? [];
    Promise.all([
      listMediaSizes(doc.id).catch(() => undefined),
      Promise.all(
        collections.map(async (c) => [c.id, await listEntries(doc.id, c.id).catch(() => [])] as const),
      ),
    ]).then(([present, entries]) =>
      setChecks(checkSite(store.getState().doc, registry, present, Object.fromEntries(entries)).checks),
    );
  }, [props.open, doc.id, store]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setSaved(null);
    setJob(null);
    try {
      const exported = await exportAstro(store.getState().doc, site);
      setResult(exported);
      setJob(exported.build ?? null);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, String(e));
      setError(err.message);
      if (err.diagnostics.length) setChecks(err.diagnostics as Check[]);
    } finally {
      setBusy(false);
    }
  };

  const errors = checks?.filter((c) => c.severity === 'error') ?? [];
  const warnings = checks?.filter((c) => c.severity === 'warning') ?? [];
  const goTo = (c: Check) => {
    if (c.pageId) store.setPage(c.pageId);
    const node = c.path[0] === 'nodes' ? String(c.path[1]) : null;
    if (node) store.select(node);
    dialog.current?.close();
  };
  const list = (items: Check[], Icon: typeof CircleAlert) => (
    <ul className="checks">
      {items.map((c, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static list for this run.
        <li key={i}>
          <Icon aria-hidden="true" size={14} />
          {c.pageId || c.path[0] === 'nodes' ? (
            <button type="button" className="checks-link" onClick={() => goTo(c)}>
              {tm(c.message)}
            </button>
          ) : (
            <span>{tm(c.message)}</span>
          )}
        </li>
      ))}
    </ul>
  );
  const zip = job?.state === 'done' && job.staticDownload ? `./api/exports/${job.staticDownload}.zip` : null;

  return (
    <dialog
      ref={dialog}
      className="ui-dialog export-dialog"
      onClose={props.onClose}
      aria-labelledby="export-title"
    >
      <h2 id="export-title">{site ? t('export.siteTitle') : t('export.sourcesTitle')}</h2>
      <p className="hint">{site ? t('export.siteIntro') : t('export.sourcesIntro')}</p>
      {!checks ? (
        <p>{t('export.checking')}</p>
      ) : (
        <>
          <h3>{t('export.checks')}</h3>
          {errors.length === 0 && warnings.length === 0 && <p>{t('export.noProblem')}</p>}
          {errors.length > 0 && (
            <>
              <p role="alert">
                <strong>{t('export.errors', { count: errors.length })}</strong>
                {t('export.errorsHint')}
              </p>
              {list(errors, CircleAlert)}
            </>
          )}
          {warnings.length > 0 && (
            <>
              <p>
                <strong>{t('export.warnings', { count: warnings.length })}</strong>
                {t('export.warningsHint')}
              </p>
              {list(warnings, TriangleAlert)}
            </>
          )}
        </>
      )}
      {!site && result && (
        <p className="export-result" role="status">
          {t('export.sources')}
          <code>{result.path}</code>
          {result.download && !desktop && (
            <>
              {' '}
              <a href={`./api/exports/${result.download}.tar.gz`} download>
                {t('export.download')}
              </a>
            </>
          )}
        </p>
      )}
      {building && (
        <p className="export-build" role="status">
          {t('export.building')}
          {job.log.length > 0 && <code>{job.log.at(-1)}</code>}
        </p>
      )}
      {zip && !saved && (
        <p className="export-result" role="status">
          {t('export.siteReady')}
        </p>
      )}
      {saved && (
        <p className="export-result" role="status">
          {t('export.saved')}
          <code>{saved}</code>{' '}
          <Button type="button" size="sm" icon={FolderOpen} onClick={() => void revealFile(saved)}>
            {t('export.reveal')}
          </Button>
        </p>
      )}
      {job?.state === 'cancelled' && <p role="status">{t('export.buildCancelled')}</p>}
      {job?.state === 'failed' && (
        <div className="field-error" role="alert">
          <p>{t('export.buildFailed')}</p>
          <pre className="export-log">{job.log.slice(-10).join('\n')}</pre>
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {t('export.failed', { message: error })}
        </p>
      )}
      <div className="dialog-actions">
        <Button type="button" onClick={() => dialog.current?.close()}>
          {t('export.close')}
        </Button>
        {building && (
          <Button type="button" onClick={() => void buildState(job.id, true).then(setJob)}>
            {t('export.cancelBuild')}
          </Button>
        )}
        {zip && desktop && job?.staticDownload ? (
          <Button
            type="button"
            variant={saved ? 'default' : 'primary'}
            icon={Save}
            onClick={() => void save(job.staticDownload as string)}
          >
            {t('export.saveZip')}
          </Button>
        ) : zip ? (
          // A link styled as the primary button: the browser downloads the file.
          <a className="ui-button ui-primary ui-md" href={zip} download>
            <Download aria-hidden="true" size={16} />
            {t('export.downloadZip')}
          </a>
        ) : !site && result?.download && desktop ? (
          <Button
            type="button"
            variant={saved ? 'default' : 'primary'}
            icon={Save}
            onClick={() => void save(result.download as string)}
          >
            {t('export.saveSources')}
          </Button>
        ) : (
          <Button
            type="button"
            variant="primary"
            icon={site ? PackageOpen : Code}
            disabled={!checks || errors.length > 0 || busy || building}
            onClick={() => void run()}
          >
            {busy ? t('export.exporting') : site ? t('export.prepareSite') : t('export.export')}
          </Button>
        )}
      </div>
    </dialog>
  );
}
