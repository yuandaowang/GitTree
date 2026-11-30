import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { isProtectedBranch } from '../../../lib/protectedBranch';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { GitBranch, X, Plus, Trash2, GitMerge, Edit2, Check } from 'lucide-react';

export function BranchModal() {
  const { t } = useTranslation('repo');
  const {
    activeModal,
    setActiveModal,
    branches,
    createBranch,
    checkoutBranch,
    deleteBranch,
    mergeBranch,
    renameBranch,
    executingCmd,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      branches: s.branches,
      createBranch: s.createBranch,
      checkoutBranch: s.checkoutBranch,
      deleteBranch: s.deleteBranch,
      mergeBranch: s.mergeBranch,
      renameBranch: s.renameBranch,
      executingCmd: s.executingCmd,
    }))
  );

  const [newBranchName, setNewBranchName] = useState('');
  const [checkoutNew, setCheckoutNew] = useState(true);
  const [noFfMerge, setNoFfMerge] = useState(false);
  const [renamingBranch, setRenamingBranch] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');

  useEscapeKey(activeModal === 'branch', () => {
    if (renamingBranch) {
      setRenamingBranch(null);
    } else {
      setActiveModal(null);
    }
  });

  if (activeModal !== 'branch') return null;

  const localBranches = branches.filter((b) => !b.isRemote);
  const currentBranch = localBranches.find((b) => b.isCurrent)?.name;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    const ok = await createBranch(newBranchName.trim(), checkoutNew);
    if (ok) {
      setNewBranchName('');
      setActiveModal(null);
    }
  };

  const handleDelete = async (name: string) => {
    const confirmed = await confirmDialog({
      title: t('dialogs.branch.deleteTooltip'),
      message: t('dialogs.branch.confirmDelete', { name }),
      danger: true,
    });
    if (!confirmed) return;

    const res = await deleteBranch(name, false);
    if (!res.ok && res.unmerged) {
      const protectedName = isProtectedBranch(
        name,
        useWorkspaceStore.getState().settings.protectedBranches
      )
        ? name
        : undefined;
      const forceConfirmed = await confirmDialog({
        title: t('dialogs.branch.deleteTooltip'),
        message: t('dialogs.branch.confirmForceDelete', { name }),
        danger: true,
        requireText: protectedName,
      });
      if (forceConfirmed) {
        await deleteBranch(name, true, protectedName);
      }
    }
  };

  const handleMerge = async (name: string) => {
    const confirmed = await confirmDialog({
      title: t('dialogs.branch.merge'),
      message: t('dialogs.branch.confirmMerge', {
        source: name,
        target: currentBranch ?? 'HEAD',
      }),
      confirmText: t('dialogs.branch.merge'),
    });
    if (confirmed) {
      const ok = await mergeBranch(name, noFfMerge);
      if (ok) setActiveModal(null);
    }
  };

  const handleRenameSubmit = async (oldName: string) => {
    const trimmed = renameInput.trim();
    if (!trimmed || trimmed === oldName) {
      setRenamingBranch(null);
      return;
    }
    const ok = await renameBranch(oldName, trimmed);
    if (ok) {
      setRenamingBranch(null);
      setRenameInput('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-teal-600" />
            <span>{t('dialogs.branch.title', { branch: currentBranch ?? 'HEAD' })}</span>
          </h2>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Create Form */}
          <form
            onSubmit={handleCreate}
            className="space-y-3 p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800"
          >
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              {t('dialogs.branch.createTitle')}
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder={t('dialogs.branch.placeholder')}
                className="flex-1 h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
              />
              <button
                type="submit"
                disabled={executingCmd || !newBranchName.trim()}
                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('dialogs.branch.createButton')}</span>
              </button>
            </div>
            <div className="flex items-center justify-between pt-0.5">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkoutNew}
                  onChange={(e) => setCheckoutNew(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span className="text-gray-600 dark:text-gray-400">
                  {t('dialogs.branch.checkoutNew')}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={noFfMerge}
                  onChange={(e) => setNoFfMerge(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span className="text-gray-600 dark:text-gray-400">
                  {t('dialogs.branch.noFf')}
                </span>
              </label>
            </div>
          </form>

          {/* Existing Local Branches */}
          <div className="space-y-2">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              {t('dialogs.branch.localListTitle', { count: localBranches.length })}
            </span>
            <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
              {localBranches.map((b) => (
                <div
                  key={b.name}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${
                    b.isCurrent
                      ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-900 dark:text-teal-200 font-bold'
                      : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-800 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate flex-1 min-w-0 pr-2">
                    <GitBranch className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    {renamingBranch === b.name ? (
                      <div className="flex items-center gap-1 flex-1">
                        <input
                          type="text"
                          autoFocus
                          value={renameInput}
                          onChange={(e) => setRenameInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleRenameSubmit(b.name);
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              setRenamingBranch(null);
                            }
                          }}
                          className="h-6 px-2 text-xs bg-white dark:bg-gray-900 border border-teal-500 rounded font-mono flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameSubmit(b.name)}
                          className="p-1 text-teal-600 hover:bg-teal-100 rounded"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="truncate font-mono">{b.name}</span>
                        {b.isCurrent && (
                          <span className="text-[10px] bg-teal-600 text-white px-1.5 py-0.2 rounded font-sans">
                            {t('dialogs.branch.currentBadge')}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!b.isCurrent && (
                      <>
                        <button
                          type="button"
                          onClick={() => void checkoutBranch(b.name)}
                          className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 hover:bg-teal-600 hover:text-white font-medium transition-colors"
                        >
                          {t('dialogs.branch.checkout')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMerge(b.name)}
                          className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 hover:bg-blue-600 hover:text-white font-medium flex items-center gap-1 transition-colors"
                          title={t('dialogs.branch.mergeTooltip', { name: b.name })}
                        >
                          <GitMerge className="w-3 h-3" />
                          <span>{t('dialogs.branch.merge')}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingBranch(b.name);
                        setRenameInput(b.name);
                      }}
                      className="p-1 hover:text-teal-600 text-gray-400"
                      title={t('dialogs.branch.renameTooltip')}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {!b.isCurrent && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(b.name)}
                        className="p-1 hover:text-rose-600 text-gray-400"
                        title={t('dialogs.branch.deleteTooltip')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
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
