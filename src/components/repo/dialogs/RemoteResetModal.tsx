import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowDown, GitBranch, GitCompare, RefreshCw, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { splitRemoteBranch } from '../../../lib/gitRemote';
import { isProtectedBranch } from '../../../lib/protectedBranch';
import { tauriApi } from '../../../lib/tauri';
import { isRepoPathTrusted, useRepoStore } from '../../../stores/useRepoStore';
import { useRepoTransferring } from '../../../stores/useTransferStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import type { ResetMode, ResetPreview } from '../../../types';

const modes: ResetMode[] = ['keep', 'soft', 'mixed', 'hard'];

export function RemoteResetModal() {
  const path = useRepoStore((s) => s.currentRepoPath);
  const target = useRepoStore((s) => s.resetTarget);
  if (!path || !target) return null;
  return <ResetForm key={JSON.stringify([path, target])} path={path} target={target} />;
}

function ResetForm({ path, target }: { path: string; target: string }) {
  const { t } = useTranslation(['repo', 'common']);
  const { setActiveModal, doFetch } = useRepoStore.getState();
  const remotes = useRepoStore((s) => s.remotes);
  const source = splitRemoteBranch(target, remotes);
  const transferring = useRepoTransferring(path);
  const trusted = useWorkspaceStore((s) => isRepoPathTrusted(path, s));
  const protectedBranches = useWorkspaceStore((s) => s.settings.protectedBranches);
  const [preview, setPreview] = useState<ResetPreview | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<ResetMode>('keep');
  const [backup, setBackup] = useState(true);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => setActiveModal(null);
  useEscapeKey(!busy, close);

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setMode('keep');
    setBackup(true);
    setConfirmation('');
    setError('');
    void tauriApi.previewRemoteReset(path, target).then(
      (data) => { if (!cancelled) setPreview(data); },
      (err) => {
        if (!cancelled) setError(t(String(err) === 'RESET_NO_BRANCH'
          ? 'repo:remoteReset.noBranch' : 'repo:remoteReset.unavailable', { error: String(err) }));
      }
    );
    return () => { cancelled = true; };
  }, [path, target, revision, t]);

  const snapshot = preview?.snapshot;
  const requireName = snapshot && (isProtectedBranch(snapshot.localBranch, protectedBranches) || !backup);
  const sameTip = snapshot && snapshot.localOid === snapshot.remoteOid;
  const writesFiles = mode === 'keep' || mode === 'hard';
  const conflict = preview?.untrackedConflict;
  const disabled = (writesFiles && !!conflict) || !preview || !trusted || busy || transferring || sameTip ||
    preview.inProgress || (mode === 'hard' && preview.snapshot.dirty > 0) ||
    (requireName && confirmation !== snapshot.localBranch);

  const compare = (base: string, head: string, showCommits = false) => {
    useRepoStore.setState({ activeModal: 'compare', resetComparison: { base, head, showCommits } });
  };

  const submit = async () => {
    if (!snapshot || disabled) return;
    setBusy(true);
    setError('');
    try {
      const { result, backupBranch } = await tauriApi.gitResetToRemote(
        path, snapshot, mode, backup, requireName ? confirmation : undefined
      );
      if (backupBranch) toast.success(t('repo:remoteReset.saved', { name: backupBranch }));
      if (result.stderr.startsWith('RESET_UNTRACKED:')) {
        setRevision((n) => n + 1);
        return;
      }
      const store = useRepoStore.getState();
      if (store.currentRepoPath === path) {
        useRepoStore.setState({
          lastCmdResult: {
            ...result, timestamp: new Date().toLocaleTimeString(),
            commandLabel: `git reset --${mode} ${snapshot.remoteOid.slice(0, 8)}`,
          },
        });
        if (result.success && store.activeModal === 'remoteReset' && store.resetTarget === target) close();
        await store.loadRepoData({ silent: true });
        const latest = useRepoStore.getState();
        if (result.success && latest.currentRepoPath === path && latest.viewMode === 'history') {
          void latest.setSelectedCommitId(snapshot.remoteOid);
        }
      }
      void useWorkspaceStore.getState().refreshSingleProjectByPath(path);
      if (!result.success) setError(result.stderr || result.stdout);
      else toast.success(t('repo:toast.resetDone', { mode, sha: snapshot.remoteOid.slice(0, 8) }));
    } catch (err) {
      const message = String(err);
      if (message.startsWith('RESET_UNTRACKED:')) {
        setRevision((n) => n + 1);
      } else if (message.startsWith('RESET_')) {
        setPreview(null);
        setError(t('repo:remoteReset.changed'));
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="remote-reset-title"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-gray-200 bg-white shadow-2xl text-xs text-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-800 px-5 py-4">
          <h2 id="remote-reset-title" className="font-bold text-sm flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-teal-600" />{t('repo:remoteReset.title')}
          </h2>
          <button disabled={busy} onClick={close} aria-label={t('common:actions.close')}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          {!preview && !error && <RefreshCw className="animate-spin w-5 h-5 mx-auto text-teal-600" />}
          {preview && snapshot && (
            <>
              <div className="rounded-lg border border-gray-200 dark:border-gray-700">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2 p-3 items-center">
                  <span>{t('repo:remoteReset.local')}</span>
                  <strong className="font-mono break-all">{snapshot.localBranch}</strong>
                  <code>{snapshot.localOid.slice(0, 8)}</code>
                  <ArrowDown className="w-3.5 h-3.5 text-gray-400" />
                  <span className="text-gray-500 dark:text-gray-400 col-span-2">
                    {t('repo:remoteReset.distance', { ahead: preview.ahead, behind: preview.behind })}
                  </span>
                  <span>{t('repo:remoteReset.target')}</span>
                  <strong className="font-mono text-teal-700 dark:text-teal-300 break-all">{target}</strong>
                  <code>{snapshot.remoteOid.slice(0, 8)}</code>
                </div>
                <div className="flex justify-between border-t border-gray-200 dark:border-gray-700 p-2.5 text-teal-700 dark:text-teal-300">
                  <button disabled={busy} className="flex gap-1.5 items-center" onClick={() => compare(snapshot.localOid, snapshot.remoteOid)}>
                    <GitCompare className="w-3.5 h-3.5" />{t('repo:toolbar.compare')}
                  </button>
                  {source && <button disabled={!trusted || busy || transferring} className="flex items-center gap-1.5 disabled:opacity-50"
                    onClick={async () => {
                      setBusy(true);
                      try { await doFetch(source.remote); } finally { setBusy(false); setRevision((n) => n + 1); }
                    }}>
                    <RefreshCw className={`w-3.5 h-3.5 ${transferring ? 'animate-spin' : ''}`} />
                    {t('repo:sidebar.fetchRemote', { name: source.remote })}
                  </button>}
                </div>
              </div>
              {preview.rewrite ? (
                <div className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 space-y-1.5">
                  <strong className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" />{t('repo:remoteReset.rewritten')}</strong>
                  <p>{t('repo:remoteReset.previous', { sha: preview.rewrite.previousTip.slice(0, 8), count: preview.rewrite.localCommits })}</p>
                  {preview.rewrite.localCommits > 0 && <>
                    <p>{t('repo:remoteReset.migrate')}</p>
                    <button className="font-semibold underline" disabled={busy}
                      onClick={() => preview.rewrite && compare(preview.rewrite.previousTip, snapshot.localOid, true)}>
                      {t('repo:remoteReset.reviewLocal')}
                    </button>
                  </>}
                </div>
              ) : preview.ahead > 0 && preview.behind > 0 ? <p>{t('repo:remoteReset.unknown')}</p> : null}
              {sameTip && <p>{t('repo:remoteReset.same')}</p>}
              {preview.inProgress && <p role="alert">{t('repo:remoteReset.inProgress')}</p>}
              {conflict && (
                <div role="alert" className="flex items-center gap-3 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  <span className="min-w-0 break-words">{t('repo:remoteReset.untrackedConflict', { path: conflict })}</span>
                  <button disabled={busy} className="shrink-0 font-semibold underline"
                    onClick={() => setRevision((n) => n + 1)}>{t('common:actions.refresh')}</button>
                </div>
              )}
              {!conflict && snapshot.dirty > 0 && (
                <div className="flex items-center justify-between gap-3 text-amber-700 dark:text-amber-300">
                  <span>{t('repo:remoteReset.dirty', { count: snapshot.dirty })}</span>
                  <button className="shrink-0 font-semibold underline" disabled={busy || transferring || !trusted}
                    onClick={() => setActiveModal('stash')}>{t('repo:toolbar.stash')}</button>
                </div>
              )}
              <label className="block space-y-1.5">
                <span className="font-medium">{t('repo:remoteReset.mode')}</span>
                <select className="block w-full p-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800"
                  disabled={busy} value={mode} onChange={(e) => setMode(e.target.value as ResetMode)}>
                  {modes.map((item) => <option key={item} value={item} disabled={item === 'hard' && snapshot.dirty > 0}>{t(`repo:remoteReset.${item}`)}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="accent-teal-600" checked={backup} disabled={busy} onChange={(e) => setBackup(e.target.checked)} />
                {t('repo:remoteReset.backup')}
              </label>
              {requireName && <label className="block space-y-1.5">
                <span>{t('repo:remoteReset.confirm', { name: snapshot.localBranch })}</span>
                <input className="block w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3 py-2 font-mono"
                  value={confirmation} disabled={busy} autoComplete="off" onChange={(e) => setConfirmation(e.target.value)} />
              </label>}
              {!trusted && <p role="alert">{t('repo:trust.blocked')}</p>}
            </>
          )}
          {error && <p role="alert" className="break-words whitespace-pre-wrap text-rose-600 dark:text-rose-400">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-200 dark:border-gray-800">
          <button className="px-3 py-2" onClick={close} disabled={busy}>{t('common:actions.cancel')}</button>
          {!preview && error ? <button onClick={() => setRevision((n) => n + 1)} className="px-3 py-2 bg-teal-600 text-white rounded-lg">{t('common:actions.refresh')}</button> :
          <button disabled={disabled} onClick={() => void submit()}
            className="rounded-lg bg-rose-600 text-white px-3 py-2 font-semibold disabled:opacity-50">{t('repo:remoteReset.submit')}</button>}
        </div>
      </div>
    </div>
  );
}
