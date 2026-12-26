import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  GitBranch,
  Tag,
  GitCommit,
  GitMerge,
  RotateCcw,
  Undo2,
  Copy,
  ChevronRight,
  Check,
  Sparkles,
  RefreshCw,
  X,
  Layers,
  SearchCode,
  Plus,
  Minus,
  Archive,
  FileEdit,
} from 'lucide-react';
import type { BranchInfo, CommitInfo } from '../../types';
import { isUncommittedNodeId } from '../../lib/commitGraph';
import { useRepoStore } from '../../stores/useRepoStore';
import { useRepoTransferring } from '../../stores/useTransferStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { isProtectedBranch } from '../../lib/protectedBranch';

export interface CommitContextTarget {
  commit: CommitInfo;
  pointingBranches: BranchInfo[];
  x: number;
  y: number;
}

type CommitPromptState =
  | { kind: 'branch'; commit: CommitInfo }
  | { kind: 'tag'; commit: CommitInfo }
  | null;

type SubmenuKey = 'reset' | 'copy' | null;

interface CommitContextMenuProps {
  target: CommitContextTarget | null;
  onClose: () => void;
}

export function CommitContextMenu({ target, onClose }: CommitContextMenuProps) {
  const { t } = useTranslation(['repo', 'common']);
  const {
    branches,
    files,
    checkoutBranch,
    createBranch,
    createTag,
    mergeBranch,
    cherryPickCommit,
    revertCommit,
    resetToCommit,
    rebaseOnto,
    openInteractiveRebase,
    openBisectModal,
    stageAll,
    unstageAll,
    discardFiles,
    setViewMode,
    openStashModal,
    executingCmd: executingLocal,
    currentRepoPath,
  } = useRepoStore(
    useShallow((s) => ({
      branches: s.branches,
      files: s.files,
      checkoutBranch: s.checkoutBranch,
      createBranch: s.createBranch,
      createTag: s.createTag,
      mergeBranch: s.mergeBranch,
      cherryPickCommit: s.cherryPickCommit,
      revertCommit: s.revertCommit,
      resetToCommit: s.resetToCommit,
      rebaseOnto: s.rebaseOnto,
      openInteractiveRebase: s.openInteractiveRebase,
      openBisectModal: s.openBisectModal,
      stageAll: s.stageAll,
      unstageAll: s.unstageAll,
      discardFiles: s.discardFiles,
      setViewMode: s.setViewMode,
      openStashModal: s.openStashModal,
      executingCmd: s.executingCmd,
      currentRepoPath: s.currentRepoPath,
    }))
  );
  const transferring = useRepoTransferring(currentRepoPath);
  const executingCmd = executingLocal || transferring;

  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const [openSubmenu, setOpenSubmenu] = useState<SubmenuKey>(null);
  const [flipSubmenuLeft, setFlipSubmenuLeft] = useState(false);

  const [promptState, setPromptState] = useState<CommitPromptState>(null);
  const [inputValue, setInputValue] = useState('');
  const [tagMessage, setTagMessage] = useState('');
  const [checkoutAfterCreate, setCheckoutAfterCreate] = useState(true);

  useEffect(() => {
    setOpenSubmenu(null);
  }, [target]);

  useLayoutEffect(() => {
    if (!target || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    const left = Math.min(Math.max(margin, target.x), maxLeft);
    const top = Math.min(Math.max(margin, target.y), maxTop);
    setPosition({ left, top });
    setFlipSubmenuLeft(left + rect.width + 230 > window.innerWidth - margin);
  }, [target]);

  useEffect(() => {
    if (!target) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const handleDismiss = () => onClose();

    document.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [target, onClose]);

  useEffect(() => {
    if (!promptState) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPromptState(null);
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [promptState]);

  const currentBranch = branches.find((b) => b.isCurrent);
  const currentBranchName = currentBranch?.name ?? 'HEAD';
  const currentHeadCommitId = currentBranch?.commitId ?? null;

  const copyText = async (text: string) => {
    onClose();
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('repo:toast.copiedPath'));
    } catch (e: unknown) {
      toast.error(t('repo:toast.copyPathFailed', { error: String(e) }));
    }
  };

  const openBranchPrompt = (commit: CommitInfo) => {
    onClose();
    setInputValue('');
    setCheckoutAfterCreate(true);
    setPromptState({ kind: 'branch', commit });
  };

  const openTagPrompt = (commit: CommitInfo) => {
    onClose();
    setInputValue('');
    setTagMessage('');
    setPromptState({ kind: 'tag', commit });
  };

  const handlePromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptState || !inputValue.trim()) return;

    if (promptState.kind === 'branch') {
      const ok = await createBranch(inputValue.trim(), checkoutAfterCreate, promptState.commit.id);
      if (ok) setPromptState(null);
    } else {
      const ok = await createTag(
        inputValue.trim(),
        tagMessage.trim() || undefined,
        promptState.commit.id
      );
      if (ok) setPromptState(null);
    }
  };

  const renderContextMenu = () => {
    if (!target) return null;
    const { commit, pointingBranches } = target;
    if (isUncommittedNodeId(commit.id)) {
      const stagedFiles = files.filter((f) => f.isStaged);
      const unstagedFiles = files.filter((f) => !f.isStaged);
      return createPortal(
        <div
          ref={menuRef}
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
          style={{ left: `${position.left}px`, top: `${position.top}px` }}
          className="fixed z-50 min-w-56 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
        >
          <MenuItem
            icon={<FileEdit className="w-3.5 h-3.5 text-teal-600" />}
            label={t('repo:graph.contextMenu.openStatusView')}
            onClick={() => {
              onClose();
              setViewMode('status');
            }}
          />

          <MenuSeparator />

          <MenuItem
            icon={<Plus className="w-3.5 h-3.5 text-emerald-600" />}
            label={t('repo:graph.contextMenu.stageAll')}
            disabled={unstagedFiles.length === 0}
            onClick={() => {
              onClose();
              void stageAll();
            }}
          />
          <MenuItem
            icon={<Minus className="w-3.5 h-3.5 text-amber-600" />}
            label={t('repo:graph.contextMenu.unstageAll')}
            disabled={stagedFiles.length === 0}
            onClick={() => {
              onClose();
              void unstageAll();
            }}
          />
          <MenuItem
            icon={<Archive className="w-3.5 h-3.5 text-blue-600" />}
            label={t('repo:graph.contextMenu.stashChanges')}
            onClick={() => {
              onClose();
              openStashModal();
            }}
          />

          <MenuSeparator />

          <MenuItem
            icon={<GitBranch className="w-3.5 h-3.5 text-blue-600" />}
            label={t('repo:graph.contextMenu.createBranchFromHead')}
            disabled={!currentHeadCommitId}
            onClick={() => {
              if (!currentHeadCommitId) return;
              openBranchPrompt({
                ...commit,
                id: currentHeadCommitId,
                shortId: currentHeadCommitId.slice(0, 7),
              });
            }}
          />

          <MenuSeparator />

          <MenuItem
            icon={<RotateCcw className="w-3.5 h-3.5 text-rose-500" />}
            label={t('repo:graph.contextMenu.discardAllUnstaged')}
            danger
            disabled={unstagedFiles.length === 0}
            onClick={() => {
              onClose();
              void confirmDialog({
                title: t('repo:graph.uncommitted.confirmDiscardAllTitle'),
                message: t('repo:graph.uncommitted.confirmDiscardAllMsg', {
                  count: unstagedFiles.length,
                }),
                danger: true,
              }).then((ok) => {
                if (ok) void discardFiles(unstagedFiles.map((f) => f.path));
              });
            }}
          />
        </div>,
        document.body
      );
    }

    const isHeadCommit = currentHeadCommitId === commit.id;
    const localPointingBranches = pointingBranches.filter((b) => !b.isRemote && !b.isCurrent);
    const submenuAnchorClass = flipSubmenuLeft ? 'right-full mr-1' : 'left-full ml-1';

    return createPortal(
      <div
        ref={menuRef}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
        style={{ left: `${position.left}px`, top: `${position.top}px` }}
        className="fixed z-50 min-w-56 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
      >
        {/* 1. Checkout shortcuts */}
        {localPointingBranches.map((b) => (
          <MenuItem
            key={b.name}
            icon={<GitBranch className="w-3.5 h-3.5 text-teal-600" />}
            label={t('repo:graph.contextMenu.checkoutBranch', { name: b.name })}
            onClick={() => {
              onClose();
              void checkoutBranch(b.name);
            }}
          />
        ))}
        <MenuItem
          icon={<GitCommit className="w-3.5 h-3.5 text-teal-600" />}
          label={t('repo:graph.contextMenu.checkoutCommit', { sha: commit.shortId })}
          onClick={() => {
            onClose();
            void confirmDialog({
              title: t('repo:graph.contextMenu.checkoutCommit', { sha: commit.shortId }),
              message: t('repo:graph.contextMenu.confirmCheckoutCommit', {
                sha: commit.shortId,
              }),
            }).then((ok) => {
              if (ok) void checkoutBranch(commit.id);
            });
          }}
        />

        <MenuSeparator />

        {/* 2. Create Branch / Tag */}
        <MenuItem
          icon={<GitBranch className="w-3.5 h-3.5 text-blue-600" />}
          label={t('repo:graph.contextMenu.createBranch')}
          onClick={() => openBranchPrompt(commit)}
        />
        <MenuItem
          icon={<Tag className="w-3.5 h-3.5 text-amber-500" />}
          label={t('repo:graph.contextMenu.createTag')}
          onClick={() => openTagPrompt(commit)}
        />

        <MenuSeparator />

        {/* 3. Cherry-pick / Merge / Rebase / Revert */}
        <MenuItem
          icon={<Sparkles className="w-3.5 h-3.5 text-violet-600" />}
          label={t('repo:graph.contextMenu.cherryPick')}
          disabled={isHeadCommit}
          onClick={() => {
            onClose();
            void confirmDialog({
              title: t('repo:graph.contextMenu.cherryPick'),
              message: t('repo:graph.contextMenu.confirmCherryPick', {
                sha: commit.shortId,
                summary: commit.summary,
                branch: currentBranchName,
              }),
            }).then((ok) => {
              if (ok) void cherryPickCommit(commit.id);
            });
          }}
        />
        <MenuItem
          icon={<GitMerge className="w-3.5 h-3.5 text-blue-600" />}
          label={t('repo:graph.contextMenu.merge')}
          disabled={isHeadCommit}
          onClick={() => {
            onClose();
            void confirmDialog({
              title: t('repo:graph.contextMenu.merge'),
              message: t('repo:graph.contextMenu.confirmMergeCommit', {
                sha: commit.shortId,
                branch: currentBranchName,
              }),
            }).then((ok) => {
              if (ok) void mergeBranch(commit.id);
            });
          }}
        />
        <MenuItem
          icon={<RefreshCw className="w-3.5 h-3.5 text-teal-600" />}
          label={t('repo:graph.contextMenu.rebase')}
          disabled={isHeadCommit}
          onClick={() => {
            onClose();
            void confirmDialog({
              title: t('repo:graph.contextMenu.rebase'),
              message: t('repo:graph.contextMenu.confirmRebaseCommit', {
                sha: commit.shortId,
                branch: currentBranchName,
              }),
              requireText: isProtectedBranch(
                currentBranchName,
                useWorkspaceStore.getState().settings.protectedBranches
              )
                ? currentBranchName
                : undefined,
            }).then((ok) => {
              if (ok) {
                void rebaseOnto(
                  commit.id,
                  isProtectedBranch(
                    currentBranchName,
                    useWorkspaceStore.getState().settings.protectedBranches
                  )
                    ? currentBranchName
                    : undefined
                );
              }
            });
          }}
        />
        <MenuItem
          icon={<Layers className="w-3.5 h-3.5 text-teal-600" />}
          label={t('repo:graph.contextMenu.interactiveRebase')}
          disabled={isHeadCommit}
          onClick={() => {
            onClose();
            openInteractiveRebase(commit.id);
          }}
        />
        <MenuItem
          icon={<SearchCode className="w-3.5 h-3.5 text-amber-600" />}
          label={t('repo:graph.contextMenu.bisectFromBad')}
          onClick={() => {
            onClose();
            openBisectModal(commit.id);
          }}
        />
        <MenuItem
          icon={<Undo2 className="w-3.5 h-3.5 text-amber-600" />}
          label={t('repo:graph.contextMenu.revert')}
          onClick={() => {
            onClose();
            void confirmDialog({
              title: t('repo:graph.contextMenu.revert'),
              message: t('repo:graph.contextMenu.confirmRevert', {
                sha: commit.shortId,
                summary: commit.summary,
              }),
            }).then((ok) => {
              if (ok) {
                void revertCommit(commit.id, commit.parentIds.length > 1 ? 1 : undefined);
              }
            });
          }}
        />

        <MenuSeparator />

        {/* 4. Reset submenu */}
        <div
          className="relative"
          onMouseEnter={() => setOpenSubmenu('reset')}
          onMouseLeave={() => setOpenSubmenu(null)}
        >
          <SubmenuTrigger
            icon={<RotateCcw className="w-3.5 h-3.5 text-rose-500" />}
            label={t('repo:graph.contextMenu.resetSubmenu')}
            onClick={() => setOpenSubmenu((s) => (s === 'reset' ? null : 'reset'))}
          />
          {openSubmenu === 'reset' && (
            <div
              className={`absolute top-0 ${submenuAnchorClass} min-w-64 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
            >
              <MenuItem
                icon={<Check className="w-3.5 h-3.5 text-emerald-600" />}
                label={t('repo:graph.contextMenu.resetSoft')}
                onClick={() => {
                  onClose();
                  void confirmDialog({
                    title: t('repo:graph.contextMenu.resetSubmenu'),
                    message: t('repo:graph.contextMenu.confirmResetSoft', {
                      branch: currentBranchName,
                      sha: commit.shortId,
                    }),
                  }).then((ok) => {
                    if (ok) void resetToCommit(commit.id, 'soft');
                  });
                }}
              />
              <MenuItem
                icon={<RotateCcw className="w-3.5 h-3.5 text-amber-600" />}
                label={t('repo:graph.contextMenu.resetMixed')}
                onClick={() => {
                  onClose();
                  void confirmDialog({
                    title: t('repo:graph.contextMenu.resetSubmenu'),
                    message: t('repo:graph.contextMenu.confirmResetMixed', {
                      branch: currentBranchName,
                      sha: commit.shortId,
                    }),
                  }).then((ok) => {
                    if (ok) void resetToCommit(commit.id, 'mixed');
                  });
                }}
              />
              <MenuItem
                icon={<RotateCcw className="w-3.5 h-3.5 text-teal-600" />}
                label={t('repo:graph.contextMenu.resetKeep')}
                onClick={() => {
                  onClose();
                  const protectedBranch = isProtectedBranch(
                    currentBranchName, useWorkspaceStore.getState().settings.protectedBranches
                  ) ? currentBranchName : undefined;
                  void confirmDialog({
                    title: t('repo:graph.contextMenu.resetSubmenu'),
                    message: t('repo:graph.contextMenu.confirmResetKeep', {
                      branch: currentBranchName, sha: commit.shortId,
                    }),
                    requireText: protectedBranch,
                  }).then((ok) => {
                    if (ok) void resetToCommit(commit.id, 'keep', protectedBranch);
                  });
                }}
              />
              <MenuSeparator />
              <MenuItem
                icon={<RotateCcw className="w-3.5 h-3.5 text-rose-600" />}
                label={t('repo:graph.contextMenu.resetHard')}
                danger
                onClick={() => {
                  onClose();
                  const protectedBranch = isProtectedBranch(
                    currentBranchName,
                    useWorkspaceStore.getState().settings.protectedBranches
                  )
                    ? currentBranchName
                    : undefined;
                  void confirmDialog({
                    title: t('repo:graph.contextMenu.resetSubmenu'),
                    message: t('repo:graph.contextMenu.confirmResetHard', {
                      branch: currentBranchName,
                      sha: commit.shortId,
                    }),
                    danger: true,
                    requireText: protectedBranch,
                  }).then((ok) => {
                    if (ok) void resetToCommit(commit.id, 'hard', protectedBranch);
                  });
                }}
              />
            </div>
          )}
        </div>

        {/* 5. Copy Submenu */}
        <div
          className="relative"
          onMouseEnter={() => setOpenSubmenu('copy')}
          onMouseLeave={() => setOpenSubmenu(null)}
        >
          <SubmenuTrigger
            icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
            label={t('repo:graph.contextMenu.copySubmenu')}
            onClick={() => setOpenSubmenu((s) => (s === 'copy' ? null : 'copy'))}
          />
          {openSubmenu === 'copy' && (
            <div
              className={`absolute top-0 ${submenuAnchorClass} min-w-48 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
            >
              <MenuItem
                icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
                label={t('repo:graph.contextMenu.copyShortSha', { sha: commit.shortId })}
                onClick={() => void copyText(commit.shortId)}
              />
              <MenuItem
                icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
                label={t('repo:graph.contextMenu.copyFullSha')}
                onClick={() => void copyText(commit.id)}
              />
              <MenuItem
                icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
                label={t('repo:graph.contextMenu.copyMessage')}
                onClick={() => void copyText(commit.message || commit.summary)}
              />
              <MenuItem
                icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
                label={t('repo:graph.contextMenu.copyShaSummary')}
                onClick={() => void copyText(`${commit.shortId} ${commit.summary}`)}
              />
            </div>
          )}
        </div>
      </div>,
      document.body
    );
  };

  const renderPromptModal = () => {
    if (!promptState) return null;
    const isBranch = promptState.kind === 'branch';

    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        onClick={() => setPromptState(null)}
        onContextMenu={(e) => e.preventDefault()}
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800">
            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              {isBranch ? (
                <GitBranch className="w-4 h-4 text-teal-600" />
              ) : (
                <Tag className="w-4 h-4 text-amber-500" />
              )}
              <span>
                {isBranch
                  ? t('repo:graph.prompt.branchTitle', { sha: promptState.commit.shortId })
                  : t('repo:graph.prompt.tagTitle', { sha: promptState.commit.shortId })}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setPromptState(null)}
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={(e) => void handlePromptSubmit(e)} className="p-5 space-y-4 text-xs">
            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                {isBranch
                  ? t('repo:graph.prompt.branchNameLabel')
                  : t('repo:graph.prompt.tagNameLabel')}
              </label>
              <input
                type="text"
                autoFocus
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={
                  isBranch
                    ? t('repo:graph.prompt.branchPlaceholder')
                    : t('repo:graph.prompt.tagPlaceholder')
                }
                className="w-full h-8 px-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
              />
            </div>

            {isBranch ? (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkoutAfterCreate}
                  onChange={(e) => setCheckoutAfterCreate(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span className="text-gray-700 dark:text-gray-300">
                  {t('repo:graph.prompt.checkoutAfterCreate')}
                </span>
              </label>
            ) : (
              <div>
                <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                  {t('repo:graph.prompt.tagMessageLabel')}
                </label>
                <input
                  type="text"
                  value={tagMessage}
                  onChange={(e) => setTagMessage(e.target.value)}
                  placeholder={t('repo:graph.prompt.tagMessagePlaceholder')}
                  className="w-full h-8 px-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-amber-500"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
              <button
                type="button"
                onClick={() => setPromptState(null)}
                className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-medium"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={executingCmd || !inputValue.trim()}
                className={`px-4 py-1.5 text-white rounded-lg font-semibold disabled:opacity-50 ${
                  isBranch
                    ? 'bg-teal-600 hover:bg-teal-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {isBranch
                  ? t('repo:graph.prompt.branchSubmit')
                  : t('repo:graph.prompt.tagSubmit')}
              </button>
            </div>
          </form>
        </div>
      </div>,
      document.body
    );
  };

  return (
    <>
      {renderContextMenu()}
      {renderPromptModal()}
    </>
  );
}

function MenuItem({
  icon,
  label,
  disabled,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left transition-colors ${
        disabled
          ? 'opacity-40 cursor-not-allowed text-gray-400'
          : danger
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate flex-1">{label}</span>
    </button>
  );
}

function SubmenuTrigger({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      onClick={onClick}
      className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate flex-1">{label}</span>
      <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
    </button>
  );
}

function MenuSeparator() {
  return <div className="my-1 border-t border-gray-100 dark:border-gray-800" />;
}
