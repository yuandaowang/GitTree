import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, GitBranch, HardDrive, RefreshCw, Trash2, UserCheck, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { copyText } from '../../lib/clipboard';
import { formatBytes, isObjectError, summarizeGitError } from '../../lib/hygiene';
import { confirmDialog } from '../../stores/useConfirmStore';
import { failed, useHygieneStore, type HygieneResult } from '../../stores/useHygieneStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { HygieneBranch, RepoHygieneReport } from '../../types';
import { IntegrityAction, IntegrityProgress, IntegrityResult } from './RepositoryIntegrity';

const actionButton = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg font-medium border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed';
const link = 'inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline text-xs font-medium shrink-0';
const branchKey = (b: HygieneBranch) => b.name + '@' + b.tip;

interface CardProps {
  report: RepoHygieneReport;
  onClose: () => void;
  excluded?: Set<string>;
  setExcluded: (keys: Set<string>) => void;
}

export function HygieneReportCard({ report, onClose, excluded = new Set(), setExcluded }: CardProps) {
  const { t } = useTranslation(['dashboard', 'common', 'repo']);
  const { projectId: id, branches, baseBranch } = report;
  const results = useHygieneStore((s) => s.results[id]);
  const pending = useHygieneStore((s) => s.pending[id]);
  const scanning = useHygieneStore((s) => s.loading || !!s.scanError);
  const run = useHygieneStore((s) => s.run);
  if (report.pathIssue) {
    return (
      <article aria-label={report.projectName} className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 space-y-1">
        <h3 className="text-sm font-semibold break-all text-gray-950 dark:text-white">{report.projectName}</h3>
        <p className="font-mono text-[11px] break-all text-gray-500 dark:text-gray-400 select-text">{report.localPath}</p>
        <p className="text-xs text-amber-700 dark:text-amber-300">{t(`dashboard:hygiene.pathIssue.${report.pathIssue}`)}</p>
      </article>
    );
  }
  const eligible = branches.filter((b) => b.state === 'merged');
  const selected = eligible.filter((b) => !excluded.has(branchKey(b)));
  const disabled = !!(pending || scanning || report.error || !report.trusted);
  const gcError = results?.find((r) => r.kind === 'gc')?.error;
  const latestCheck = results?.find((r) => r.kind === 'integrity' || r.kind === 'gc')?.integrity;
  const checked = latestCheck && !['failed', 'cancelled'].includes(latestCheck.status);
  const checkFirst = !!gcError && isObjectError(gcError) && latestCheck?.status !== 'clean';
  const integrityAction = pending !== 'integrity' && (
    <IntegrityAction report={report} primary={checkFirst} disabled={!!pending || scanning || !report.trusted} />
  );

  const open = (tip?: string) => {
    const ws = useWorkspaceStore.getState();
    const project = ws.projects.find((p) => p.id === id && p.localPath === report.localPath);
    if (!project) return;
    if (tip) useRepoStore.getState().focusProjectCommit(report.localPath, tip);
    ws.openRepoTab(project);
    onClose();
  };

  const clean = async () => {
    if (!selected.length || disabled) return;
    const ok = await confirmDialog({
      title: t('dashboard:hygiene.actions.clean', { count: selected.length }),
      message: t('dashboard:hygiene.confirmClean', {
        name: report.projectName, base: baseBranch, branches: selected.map((b) => b.name).join('\n'),
      }),
      danger: true,
      confirmText: t('common:actions.delete'),
    });
    if (ok) await run(report, { kind: 'branches', base: baseBranch, branches: selected });
  };

  return (
    <article aria-label={report.projectName} className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200">
      <div className="p-3.5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm text-gray-950 dark:text-white font-semibold break-all">{report.projectName}</h3>
            <span className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${report.largeGitDir
              ? 'text-amber-800 bg-amber-50 dark:bg-amber-950 dark:text-amber-300'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'}`}>
              .git {formatBytes(report.gitDirSizeBytes)}
            </span>
            {pending && <span role="status" className="flex gap-1 text-xs items-center text-teal-700 dark:text-teal-300">
              <RefreshCw className="w-3 h-3 animate-spin" />{t(`dashboard:hygiene.running.${pending}`)}
            </span>}
          </div>
          <p className="font-mono text-[11px] break-all text-gray-500 dark:text-gray-400 select-text">{report.localPath}</p>
          {report.identityMismatch && <p className="text-xs text-amber-700 dark:text-amber-300 break-all">
            {t('dashboard:hygiene.localIdentityDetail', { name: report.localUserName || '—', email: report.localUserEmail || '—' })}
          </p>}
          {!report.trusted && <p className="text-xs text-amber-700 dark:text-amber-300">{t('repo:trust.blocked')}</p>}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          {report.identityMismatch && <button type="button" disabled={disabled} className={actionButton}
            onClick={() => void run(report, { kind: 'identity' })}>
            <UserCheck size={14} />{t('dashboard:hygiene.actions.unsetIdentity')}
          </button>}
          {checkFirst && integrityAction}
          <button type="button" disabled={disabled} className={actionButton} onClick={() => void run(report, { kind: 'gc' })}>
            <HardDrive size={14} />{t(gcError ? 'dashboard:hygiene.actions.retryGc' : 'dashboard:hygiene.actions.runGc')}
          </button>
          <button type="button" className={link + ' px-1.5'} onClick={() => open()}>
            <ExternalLink size={13} />{t('dashboard:hygiene.actions.openRepo')}
          </button>
          {!checkFirst && integrityAction}
        </div>
      </div>

      {report.error && <div className="px-3.5 pb-3"><GitError output={report.error} /></div>}
      {pending === 'integrity' && <IntegrityProgress id={id} />}
      {pending !== 'integrity' && results?.filter((r) => r.kind === 'integrity').map((result) => result.integrity
        ? <IntegrityResult key={result.kind} report={result.integrity} project={report.projectName}
            onDismiss={() => useHygieneStore.getState().dismiss(id, 'integrity')} />
        : <ActionResult key={result.kind} result={result} id={id} />
      )}
      {branches.length > 0 && (
        <section className="border-t border-gray-100 dark:border-gray-800 px-3.5 py-2.5">
          <div className="flex gap-2 flex-wrap justify-between items-center mb-1">
            <h4 className="text-xs font-semibold flex items-center gap-1.5 break-all">
              <GitBranch size={14} />{t('dashboard:hygiene.branchHeading', { base: baseBranch })}
            </h4>
            {eligible.length > 0 && (
              <div className="flex items-center gap-3">
                {eligible.length > 1 && <button type="button" disabled={disabled} className={link}
                  onClick={() => setExcluded(new Set(selected.length === eligible.length ? eligible.map(branchKey) : []))}>
                  {t(selected.length === eligible.length ? 'dashboard:hygiene.selectNone' : 'dashboard:hygiene.selectAll')}
                </button>}
                <button type="button" className={actionButton + ' text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950'}
                  disabled={disabled || selected.length === 0} onClick={() => void clean()}>
                  <Trash2 size={13} />{t('dashboard:hygiene.actions.clean', { count: selected.length })}
                </button>
              </div>
            )}
          </div>
          <div className="max-h-48 overflow-auto divide-y divide-gray-100 dark:divide-gray-800">
            {branches.map((b) => {
              const key = branchKey(b);
              const eligible = b.state === 'merged';
              return (
                <div key={key} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1.5 text-xs">
                  <label className="flex gap-2 items-center min-w-0">
                    <input type="checkbox" className="accent-teal-600" aria-label={b.name}
                      disabled={!eligible || disabled} checked={eligible && !excluded.has(key)}
                      onChange={(e) => {
                        const next = new Set(excluded);
                        if (e.target.checked) next.delete(key);
                        else next.add(key);
                        setExcluded(next);
                      }} />
                    <span className="font-mono break-all">{b.name}</span>
                  </label>
                  <div className="flex gap-2 items-center flex-wrap">
                    {b.upstreamGone && <span className="text-amber-700 dark:text-amber-300">{t('dashboard:hygiene.gone')}</span>}
                    <span className={eligible ? 'text-teal-700 dark:text-teal-300' : 'text-gray-500 dark:text-gray-400'}>
                      {t(`dashboard:hygiene.branch.${b.state}`)}
                    </span>
                    {b.state !== 'checkedOut' && <button className={link + ' font-mono'} type="button"
                      title={t('dashboard:hygiene.review')} onClick={() => open(b.tip)}>{b.tip.slice(0, 8)}<ExternalLink size={12} /></button>}
                  </div>
                  {b.state === 'checkedOut' && <WorktreeLink id={id} path={b.path} onClose={onClose} />}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {results?.filter((r) => r.kind !== 'integrity').map((result) => (
        <ActionResult key={result.kind} result={result} id={id} checked={result.kind === 'gc' && checked} />
      ))}
    </article>
  );
}

function WorktreeLink({ id, path, onClose }: { id: string; path: string; onClose: () => void }) {
  const { t } = useTranslation('dashboard');
  const normalize = (value: string) => value.replace(/\\/g, '/').replace(/^\/\/\?\//, '');
  const worktree = useWorkspaceStore((s) => s.worktreesMap[id]?.find((w) =>
    !w.isPrunable && normalize(w.path) === normalize(path)
  ));
  const open = () => {
    const ws = useWorkspaceStore.getState();
    const project = ws.projects.find((p) => p.id === id);
    if (project && worktree) {
      ws.openWorktreeTab(project, worktree);
      onClose();
    }
  };
  return (
    <div className="w-full pl-5 flex items-center justify-between flex-wrap gap-2">
      <span className="break-all select-text text-gray-500 dark:text-gray-400">{t('hygiene.inUse', { path })}</span>
      {worktree && <button type="button" className={link} onClick={open}>
        {t('hygiene.openWorktree')}<ExternalLink size={12} />
      </button>}
    </div>
  );
}

function GitError({ output, checked }: { output: string; checked?: boolean }) {
  const { t } = useTranslation(['dashboard', 'common']);
  const { missingCommit, message } = summarizeGitError(output);
  const copy = async () => {
    try {
      await copyText(output);
      toast.success(t('common:actions.copied'));
    } catch {
      toast.error(t('common:actions.copyFailed'));
    }
  };
  return (
    <div className="text-xs break-words select-text text-rose-700 dark:text-rose-300">
      <p>{missingCommit
        ? t(checked ? 'dashboard:hygiene.previousMissingCommit' : 'dashboard:hygiene.missingCommit', { sha: missingCommit })
        : message}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-gray-600 dark:text-gray-300">{t('dashboard:hygiene.details')}</summary>
        <div className="mt-1 rounded-lg bg-gray-950 p-2.5 text-gray-200">
          <button type="button" className="flex items-center gap-1 mb-2 ml-auto" onClick={() => void copy()}>
            <Copy size={13} />{t('common:actions.copyError')}
          </button>
          <pre className="text-[11px] max-h-40 overflow-y-auto whitespace-pre-wrap break-all">{output}</pre>
        </div>
      </details>
    </div>
  );
}

function ActionResult({ result, id, checked }: { result: HygieneResult; id: string; checked?: boolean }) {
  const { t } = useTranslation(['dashboard', 'common']);
  const { kind, beforeBytes, afterBytes, error, failures, deleted } = result;
  const problem = failed(result);
  const dismiss = useHygieneStore((s) => s.dismiss);
  const title = error ? t(`dashboard:hygiene.failed.${kind}`)
    : kind === 'branches' ? t('dashboard:hygiene.deleted', { deleted: deleted.length, skipped: failures.length })
    : kind === 'identity' ? t('dashboard:hygiene.identityReset')
    : afterBytes === null ? t('dashboard:hygiene.gcDone')
    : t('dashboard:hygiene.gcSize', { before: formatBytes(beforeBytes), after: formatBytes(afterBytes) });
  return (
    <div role={problem ? 'alert' : 'status'} className={`p-2.5 mx-3.5 mb-3 rounded-lg text-xs space-y-1 ${problem
      ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
      : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'}`}>
      <div className="flex gap-1.5 items-center">
        {problem ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
        <strong>{title}</strong>
        {kind === 'gc' && !problem && afterBytes !== null && beforeBytes > afterBytes &&
          <span>{t('dashboard:hygiene.saved', { saved: formatBytes(beforeBytes - afterBytes) })}</span>}
        <button type="button" aria-label={t('common:actions.dismiss')} className="ml-auto p-0.5"
          onClick={() => dismiss(id, kind)}><X size={14} /></button>
      </div>
      {error && <GitError output={error} checked={checked} />}
      {deleted.length > 0 && <p className="break-all select-text">{deleted.join(', ')}</p>}
      {failures.map(({ name, reason }) => (
        <div key={name} className="break-words select-text">
          <strong className="font-mono">{name}</strong> · {reason === 'BRANCH_CLEANUP_CHANGED'
            ? t('dashboard:hygiene.branchChanged') : reason}
        </div>
      ))}
    </div>
  );
}
