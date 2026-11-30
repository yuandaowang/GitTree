import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { isProtectedBranch } from '../../../lib/protectedBranch';
import { lacksForceIfIncludes } from '../../../lib/forcePush';
import { tauriApi } from '../../../lib/tauri';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { Upload, X } from 'lucide-react';

export function PushModal() {
  const { t } = useTranslation(['repo', 'common']);
  const { activeModal, setActiveModal, doPush, executingCmd, branches, remotes, pushPreset } =
    useRepoStore(
      useShallow((s) => ({
        activeModal: s.activeModal,
        setActiveModal: s.setActiveModal,
        doPush: s.doPush,
        executingCmd: s.executingCmd,
        branches: s.branches,
        remotes: s.remotes,
        pushPreset: s.pushPreset,
      }))
    );

  const localBranches = branches.filter((b) => !b.isRemote);
  const currentBranch = localBranches.find((b) => b.isCurrent)?.name || '';
  const defaultRemote =
    pushPreset?.remote ??
    remotes.find((r) => r.name === 'origin')?.name ??
    remotes[0]?.name ??
    'origin';

  const protectedBranches = useWorkspaceStore((s) => s.settings.protectedBranches);
  const [remote, setRemote] = useState(defaultRemote);
  const [targetBranch, setTargetBranch] = useState(pushPreset?.branch ?? currentBranch);
  const [setUpstream, setSetUpstream] = useState(true);
  const [forceWithLease, setForceWithLease] = useState(false);
  const [confirmBranch, setConfirmBranch] = useState('');
  const [oldGit, setOldGit] = useState(false);

  useEffect(() => {
    if (!forceWithLease) return;
    let cancelled = false;
    void tauriApi
      .getDiagnosticsInfo()
      .then((info) => {
        if (!cancelled) setOldGit(lacksForceIfIncludes(info.gitVersion));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [forceWithLease]);

  useEffect(() => {
    if (activeModal !== 'push') return;
    const initialBranch = pushPreset?.branch ?? currentBranch;
    const initialRemote =
      pushPreset?.remote ??
      remotes.find((r) => r.name === 'origin')?.name ??
      remotes[0]?.name ??
      'origin';
    const branchObj = branches.find((b) => !b.isRemote && b.name === initialBranch);
    setRemote(initialRemote);
    setTargetBranch(initialBranch);
    setSetUpstream(!branchObj?.upstream);
    setForceWithLease(Boolean(pushPreset?.forceWithLease));
    setConfirmBranch('');
  }, [activeModal, pushPreset, currentBranch, remotes, branches]);

  useEscapeKey(activeModal === 'push', () => setActiveModal(null));

  if (activeModal !== 'push') return null;

  const protectedTarget = forceWithLease && isProtectedBranch(targetBranch, protectedBranches);
  const confirmReady = !protectedTarget || confirmBranch === targetBranch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmReady) return;
    const ok = await doPush(
      remote,
      targetBranch,
      setUpstream,
      forceWithLease,
      protectedTarget ? confirmBranch : undefined
    );
    if (ok) setActiveModal(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Upload className="w-4 h-4 text-teal-600" />
            <span>{t('repo:dialogs.push.title')}</span>
          </h2>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            aria-label={t('common:actions.close')}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div>
            <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1">
              {t('repo:dialogs.push.remote')}
            </label>
            {remotes.length > 0 ? (
              <select
                value={remote}
                onChange={(e) => setRemote(e.target.value)}
                className="w-full h-8 px-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {remotes.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                    {r.url ? ` (${r.url})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                readOnly
                value={remote}
                className="w-full h-8 px-3 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-600 dark:text-gray-400"
              />
            )}
          </div>

          <div>
            <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1">
              {t('repo:dialogs.push.branch')}
            </label>
            {localBranches.length > 0 ? (
              <select
                value={targetBranch}
                onChange={(e) => {
                  const next = e.target.value;
                  setTargetBranch(next);
                  const branchObj = localBranches.find((b) => b.name === next);
                  setSetUpstream(!branchObj?.upstream);
                }}
                className="w-full h-8 px-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200 font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {localBranches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                    {b.isCurrent ? ` (${t('repo:dialogs.branch.currentBadge')})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                readOnly
                value={targetBranch}
                className="w-full h-8 px-3 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-600 dark:text-gray-400 font-mono"
              />
            )}
          </div>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={setUpstream}
              onChange={(e) => setSetUpstream(e.target.checked)}
              className="rounded border-gray-300 text-teal-600"
            />
            <span className="text-gray-700 dark:text-gray-300">
              {t('repo:dialogs.push.setUpstream')}
            </span>
          </label>

          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={forceWithLease}
              onChange={(e) => {
                setForceWithLease(e.target.checked);
                setConfirmBranch('');
              }}
              className="mt-0.5 rounded border-gray-300 text-rose-600"
            />
            <span>
              <span className="block text-gray-700 dark:text-gray-300">{t('repo:dialogs.push.forceWithLease')}</span>
              <span className="block text-[11px] text-gray-500 mt-0.5">{t('repo:dialogs.push.forceWithLeaseHint')}</span>
              {forceWithLease && oldGit && (
                <span className="block text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                  {t('repo:dialogs.push.forceIfIncludesUnavailable')}
                </span>
              )}
            </span>
          </label>

          {protectedTarget && (
            <div>
              <label className="font-semibold text-rose-700 dark:text-rose-300 block mb-1">
                {t('repo:dialogs.push.confirmProtected', { branch: targetBranch })}
              </label>
              <input
                value={confirmBranch}
                onChange={(e) => setConfirmBranch(e.target.value)}
                className="w-full h-8 px-3 font-mono bg-white dark:bg-gray-800 border border-rose-200 dark:border-rose-900 rounded-lg"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 hover:bg-gray-100 font-medium"
            >
              {t('common:actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={executingCmd || !confirmReady}
              className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <span>{executingCmd ? t('repo:dialogs.push.submitting') : t('repo:dialogs.push.submit')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
