import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  GitFork,
  X,
  Plus,
  Trash2,
  Code2,
  Terminal,
  FolderOpen,
  FolderSearch,
  Sparkles,
  Lock,
  AlertTriangle,
} from 'lucide-react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { tauriApi } from '../../../lib/tauri';

function suggestWorktreePath(repoPath: string, branchName: string): string {
  const cleanRepo = repoPath.replace(/[\\/]+$/, '');
  const sep = cleanRepo.includes('\\') ? '\\' : '/';
  const lastSep = Math.max(cleanRepo.lastIndexOf('/'), cleanRepo.lastIndexOf('\\'));
  const parent = lastSep > 0 ? cleanRepo.slice(0, lastSep) : cleanRepo;
  const repoName = lastSep >= 0 ? cleanRepo.slice(lastSep + 1) : 'repo';
  const safeBranch = branchName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return safeBranch ? `${parent}${sep}${repoName}-${safeBranch}` : `${parent}${sep}${repoName}-wt`;
}

export function WorktreeModal() {
  const { t } = useTranslation('repo');
  const {
    activeModal,
    setActiveModal,
    currentRepoPath,
    worktrees,
    branches,
    addWorktree,
    removeWorktree,
    pruneWorktrees,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      currentRepoPath: s.currentRepoPath,
      worktrees: s.worktrees,
      branches: s.branches,
      addWorktree: s.addWorktree,
      removeWorktree: s.removeWorktree,
      pruneWorktrees: s.pruneWorktrees,
    }))
  );

  const [createNewBranch, setCreateNewBranch] = useState(true);
  const [branchName, setBranchName] = useState('');
  const [baseRef, setBaseRef] = useState('');
  const [targetPath, setTargetPath] = useState('');
  const [pathManuallyEdited, setPathManuallyEdited] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isOpen = activeModal === 'worktree';
  useEscapeKey(isOpen, () => setActiveModal(null));

  const localBranches = useMemo(
    () => branches.filter((b) => !b.isRemote),
    [branches]
  );

  useEffect(() => {
    if (!isOpen) return;
    setCreateNewBranch(true);
    setBranchName('');
    setBaseRef('');
    setPathManuallyEdited(false);
    setTargetPath(currentRepoPath ? suggestWorktreePath(currentRepoPath, 'wt') : '');
  }, [isOpen, currentRepoPath]);

  useEffect(() => {
    if (!isOpen || pathManuallyEdited || !currentRepoPath) return;
    setTargetPath(suggestWorktreePath(currentRepoPath, branchName || 'wt'));
  }, [isOpen, branchName, pathManuallyEdited, currentRepoPath]);

  if (!isOpen) return null;

  const hasPrunable = worktrees.some((w) => w.isPrunable);

  const handleBrowse = async () => {
    try {
      const picked = await tauriApi.pickDirectory();
      if (picked) {
        setPathManuallyEdited(true);
        setTargetPath(picked);
      }
    } catch (e: unknown) {
      toast.error(String(e));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim() || !targetPath.trim() || submitting) return;
    setSubmitting(true);
    try {
      const ok = await addWorktree(
        targetPath.trim(),
        branchName.trim(),
        createNewBranch,
        createNewBranch && baseRef.trim() ? baseRef.trim() : undefined
      );
      if (ok) {
        setBranchName('');
        setBaseRef('');
        setPathManuallyEdited(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (wtPath: string, dirtyCount: number) => {
    const ok = await confirmDialog({
      title: t('dialogs.worktree.remove'),
      message:
        dirtyCount > 0
          ? t('dialogs.worktree.confirmForceRemove', { path: wtPath })
          : t('dialogs.worktree.confirmRemove', { path: wtPath }),
      danger: true,
    });
    if (!ok) return;
    await removeWorktree(wtPath, dirtyCount > 0);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <GitFork className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {t('dialogs.worktree.title')}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {t('dialogs.worktree.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Create Form */}
          <form
            onSubmit={handleCreate}
            className="p-4 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                {t('dialogs.worktree.createTitle')}
              </span>
              <div className="flex items-center bg-gray-200/70 dark:bg-gray-800 p-0.5 rounded-md text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setCreateNewBranch(true);
                    setBranchName('');
                  }}
                  className={`px-2 py-0.5 rounded font-medium transition-colors ${
                    createNewBranch
                      ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-600 dark:text-gray-400'
                  }`}
                >
                  {t('dialogs.worktree.modeNewBranch')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreateNewBranch(false);
                    const candidate = localBranches.find((b) => !b.isCurrent)?.name ?? '';
                    setBranchName(candidate);
                  }}
                  className={`px-2 py-0.5 rounded font-medium transition-colors ${
                    !createNewBranch
                      ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-600 dark:text-gray-400'
                  }`}
                >
                  {t('dialogs.worktree.modeExistingBranch')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-1">
                  {t('dialogs.worktree.branchLabel')}
                </label>
                {createNewBranch ? (
                  <input
                    type="text"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder={t('dialogs.worktree.branchPlaceholder')}
                    className="w-full h-8 px-2.5 text-xs bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
                  />
                ) : (
                  <select
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
                  >
                    {localBranches.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {createNewBranch && (
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-1">
                    {t('dialogs.worktree.baseRefLabel')}
                  </label>
                  <input
                    type="text"
                    value={baseRef}
                    onChange={(e) => setBaseRef(e.target.value)}
                    placeholder={t('dialogs.worktree.baseRefPlaceholder')}
                    className="w-full h-8 px-2.5 text-xs bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-1">
                {t('dialogs.worktree.pathLabel')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={targetPath}
                  onChange={(e) => {
                    setPathManuallyEdited(true);
                    setTargetPath(e.target.value);
                  }}
                  placeholder={t('dialogs.worktree.pathPlaceholder')}
                  className="flex-1 h-8 px-2.5 text-xs font-mono bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                <button
                  type="button"
                  onClick={() => void handleBrowse()}
                  className="h-8 px-3 inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                  <span>{t('dialogs.worktree.browse')}</span>
                </button>
                <button
                  type="submit"
                  disabled={!branchName.trim() || !targetPath.trim() || submitting}
                  className="h-8 px-3.5 inline-flex items-center gap-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {submitting ? t('dialogs.worktree.submitting') : t('dialogs.worktree.submit')}
                  </span>
                </button>
              </div>
            </div>
          </form>

          {/* Worktree List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-gray-700 dark:text-gray-300">
                {t('dialogs.worktree.listTitle', { count: worktrees.length })}
              </h4>
              {hasPrunable && (
                <button
                  type="button"
                  onClick={() => void pruneWorktrees()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{t('dialogs.worktree.pruneButton')}</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {worktrees.map((wt) => (
                <div
                  key={wt.path}
                  className="p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-gray-900 dark:text-white">
                        {wt.branch || wt.name}
                      </span>
                      {wt.isMain && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold">
                          {t('sidebar.worktreeMainBadge')}
                        </span>
                      )}
                      {wt.headShortId && (
                        <span className="text-[10px] font-mono text-gray-500">
                          {wt.headShortId}
                        </span>
                      )}
                      {wt.dirtyFiles > 0 && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-medium">
                          {t('dialogs.worktree.dirtyBadge', { count: wt.dirtyFiles })}
                        </span>
                      )}
                      {wt.isLocked && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.2 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                          <Lock className="w-2.5 h-2.5" />
                          {t('dialogs.worktree.lockedBadge')}
                        </span>
                      )}
                      {wt.isPrunable && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.2 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {t('dialogs.worktree.prunableBadge')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-gray-500 dark:text-gray-400 truncate">
                      {wt.path}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!wt.isPrunable && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void tauriApi.openInEditor(wt.path).catch((e) => toast.error(String(e)))
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                        >
                          <Code2 className="w-3 h-3" />
                          <span>{t('dialogs.worktree.openEditor')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void tauriApi
                              .openInTerminal(wt.path)
                              .catch((e) => toast.error(String(e)))
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                        >
                          <Terminal className="w-3 h-3" />
                          <span>{t('dialogs.worktree.openTerminal')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void tauriApi.openInFinder(wt.path).catch((e) => toast.error(String(e)))
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                        >
                          <FolderOpen className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    {!wt.isMain && (
                      <button
                        type="button"
                        onClick={() => void handleRemove(wt.path, wt.dirtyFiles)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t('dialogs.worktree.remove')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
