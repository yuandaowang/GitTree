import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  GitBranch,
  GitCommit,
  GitMerge,
  RefreshCw,
  RotateCcw,
  Download,
  Upload,
  Edit2,
  Trash2,
  Globe,
  Copy,
  Plus,
  X,
  Link2,
  Link2Off,
  Check,
  ChevronRight,
} from 'lucide-react';
import type { BranchInfo } from '../../types';
import { useRepoStore } from '../../stores/useRepoStore';
import { useRepoTransferring } from '../../stores/useTransferStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { isProtectedBranch } from '../../lib/protectedBranch';
import { splitRemoteBranch } from '../../lib/gitRemote';

export interface BranchContextTarget {
  branch: BranchInfo;
  x: number;
  y: number;
}

type BranchPromptState =
  | { kind: 'new'; sourceBranch: BranchInfo }
  | { kind: 'rename'; branch: BranchInfo }
  | null;

interface BranchContextMenuProps {
  target: BranchContextTarget | null;
  onClose: () => void;
}

export function BranchContextMenu({ target, onClose }: BranchContextMenuProps) {
  const { t } = useTranslation(['repo', 'common']);
  const {
    branches,
    checkoutBranch,
    createBranch,
    deleteBranch,
    deleteRemoteBranch,
    mergeBranch,
    rebaseOnto,
    renameBranch,
    setBranchUpstream,
    doPull,
    setViewMode,
    setSelectedCommitId,
    setActiveModal,
    openPushModal,
    executingCmd: executingLocal,
    currentRepoPath,
  } = useRepoStore(
    useShallow((s) => ({
      branches: s.branches,
      checkoutBranch: s.checkoutBranch,
      createBranch: s.createBranch,
      deleteBranch: s.deleteBranch,
      deleteRemoteBranch: s.deleteRemoteBranch,
      mergeBranch: s.mergeBranch,
      rebaseOnto: s.rebaseOnto,
      renameBranch: s.renameBranch,
      setBranchUpstream: s.setBranchUpstream,
      doPull: s.doPull,
      setViewMode: s.setViewMode,
      setSelectedCommitId: s.setSelectedCommitId,
      setActiveModal: s.setActiveModal,
      openPushModal: s.openPushModal,
      executingCmd: s.executingCmd,
      currentRepoPath: s.currentRepoPath,
    }))
  );
  const transferring = useRepoTransferring(currentRepoPath);
  const executingCmd = executingLocal || transferring;

  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const [promptState, setPromptState] = useState<BranchPromptState>(null);
  const [nameInput, setNameInput] = useState('');
  const [checkoutNew, setCheckoutNew] = useState(true);
  const [trackSubmenuOpen, setTrackSubmenuOpen] = useState(false);

  useLayoutEffect(() => {
    if (!target || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    setPosition({
      left: Math.min(Math.max(margin, target.x), maxLeft),
      top: Math.min(Math.max(margin, target.y), maxTop),
    });
    setTrackSubmenuOpen(false);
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

  const currentBranchName = branches.find((b) => b.isCurrent)?.name ?? 'HEAD';

  const handleDeleteLocal = async (branchName: string) => {
    const ok = await confirmDialog({
      title: t('repo:dialogs.branch.deleteTooltip'),
      message: t('repo:dialogs.branch.confirmDelete', { name: branchName }),
      danger: true,
    });
    if (!ok) return;

    const res = await deleteBranch(branchName, false);
    if (!res.ok && res.unmerged) {
      const protectedName = isProtectedBranch(
        branchName,
        useWorkspaceStore.getState().settings.protectedBranches
      )
        ? branchName
        : undefined;
      const forceOk = await confirmDialog({
        title: t('repo:dialogs.branch.deleteTooltip'),
        message: t('repo:dialogs.branch.confirmForceDelete', { name: branchName }),
        danger: true,
        requireText: protectedName,
      });
      if (forceOk) {
        await deleteBranch(branchName, true, protectedName);
      }
    }
  };

  const handleCopyName = async (name: string) => {
    onClose();
    try {
      await navigator.clipboard.writeText(name);
      toast.success(t('repo:toast.copiedPath'));
    } catch (e: unknown) {
      toast.error(t('repo:toast.copyPathFailed', { error: String(e) }));
    }
  };

  const handlePromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!promptState || !trimmed) return;

    if (promptState.kind === 'new') {
      const ok = await createBranch(trimmed, checkoutNew, promptState.sourceBranch.name);
      if (ok) setPromptState(null);
    } else {
      if (trimmed === promptState.branch.name) {
        setPromptState(null);
        return;
      }
      const ok = await renameBranch(promptState.branch.name, trimmed);
      if (ok) setPromptState(null);
    }
  };

  const renderContextMenu = () => {
    if (!target) return null;
    const { branch } = target;

    const source = splitRemoteBranch(branch.name, useRepoStore.getState().remotes);
    const remoteName = source?.remote ?? branch.name.split('/')[0];
    const remoteBranchShort = source?.branch ?? branch.name.slice(remoteName.length + 1);
    const remoteBranches = branches.filter((b) => b.isRemote);
    const submenuAnchorClass =
      typeof window !== 'undefined' && position.left + 440 > window.innerWidth
        ? 'right-full mr-1'
        : 'left-full ml-1';

    return createPortal(
      <div
        ref={menuRef}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
        style={{ left: `${position.left}px`, top: `${position.top}px` }}
        className="fixed z-50 min-w-56 max-w-sm py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
      >
        {/* 1. Checkout & Locate */}
        {branch.isRemote ? (
          <MenuItem
            icon={<GitBranch className="w-3.5 h-3.5 text-teal-600" />}
            label={t('repo:sidebar.branchMenu.checkoutRemote', { local: remoteBranchShort })}
            onClick={() => {
              onClose();
              void confirmDialog({
                title: t('repo:toolbar.branch'),
                message: t('repo:sidebar.confirmCheckoutRemote', {
                  local: remoteBranchShort,
                  remote: branch.name,
                }),
                confirmText: t('repo:dialogs.branch.checkout'),
              }).then((ok) => {
                if (ok) void createBranch(remoteBranchShort, true, branch.name);
              });
            }}
          />
        ) : (
          <MenuItem
            icon={<GitBranch className="w-3.5 h-3.5 text-teal-600" />}
            label={t('repo:sidebar.branchMenu.checkout', { name: branch.name })}
            disabled={branch.isCurrent}
            onClick={() => {
              onClose();
              void checkoutBranch(branch.name);
            }}
          />
        )}

        <MenuItem
          icon={<GitCommit className="w-3.5 h-3.5 text-blue-600" />}
          label={t('repo:sidebar.branchMenu.locateCommit')}
          disabled={!branch.commitId}
          onClick={() => {
            onClose();
            setViewMode('history');
            void setSelectedCommitId(branch.commitId);
          }}
        />

        <MenuSeparator />

        {/* 2. Branch creation + Pull / Push */}
        <MenuItem
          icon={<Plus className="w-3.5 h-3.5 text-teal-600" />}
          label={t('repo:sidebar.branchMenu.newBranch', { name: branch.name })}
          onClick={() => {
            onClose();
            setNameInput('');
            setCheckoutNew(true);
            setPromptState({ kind: 'new', sourceBranch: branch });
          }}
        />

        {!branch.isRemote && (
          <>
            {branch.isCurrent && (
              <MenuItem
                icon={<Download className="w-3.5 h-3.5 text-blue-600" />}
                label={t('repo:sidebar.branchMenu.pullCurrent')}
                onClick={() => {
                  onClose();
                  setActiveModal('pull');
                }}
              />
            )}
            <MenuItem
              icon={<Upload className="w-3.5 h-3.5 text-teal-600" />}
              label={t('repo:sidebar.branchMenu.pushBranch', { name: branch.name })}
              onClick={() => {
                const upstreamRemote = branch.upstream?.includes('/')
                  ? branch.upstream.slice(0, branch.upstream.indexOf('/'))
                  : undefined;
                onClose();
                openPushModal({ branch: branch.name, remote: upstreamRemote });
              }}
            />
            <div
              className="relative"
              onMouseEnter={() => setTrackSubmenuOpen(true)}
              onMouseLeave={() => setTrackSubmenuOpen(false)}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                onClick={() => setTrackSubmenuOpen((v) => !v)}
                className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              >
                <span className="shrink-0">
                  <Link2 className="w-3.5 h-3.5 text-indigo-500" />
                </span>
                <span className="truncate flex-1">
                  {t('repo:sidebar.branchMenu.trackRemoteSubmenu')}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              </button>
              {trackSubmenuOpen && (
                <div
                  className={`absolute top-0 ${submenuAnchorClass} min-w-56 max-h-64 overflow-y-auto py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
                >
                  {remoteBranches.length > 0 ? (
                    remoteBranches.map((rb) => {
                      const isTracked = branch.upstream === rb.name;
                      return (
                        <MenuItem
                          key={rb.name}
                          icon={
                            isTracked ? (
                              <Check className="w-3.5 h-3.5 text-teal-600" />
                            ) : (
                              <Globe className="w-3.5 h-3.5 text-gray-400" />
                            )
                          }
                          label={rb.name}
                          disabled={executingCmd}
                          onClick={() => {
                            onClose();
                            void setBranchUpstream(branch.name, rb.name);
                          }}
                        />
                      );
                    })
                  ) : (
                    <div className="px-3 py-1.5 text-[11px] text-gray-400 italic">
                      {t('repo:sidebar.branchMenu.noRemoteBranches')}
                    </div>
                  )}
                  <MenuSeparator />
                  <MenuItem
                    icon={<Link2Off className="w-3.5 h-3.5 text-amber-600" />}
                    label={t('repo:sidebar.branchMenu.unsetUpstream')}
                    disabled={executingCmd || !branch.upstream}
                    onClick={() => {
                      onClose();
                      void setBranchUpstream(branch.name);
                    }}
                  />
                </div>
              )}
            </div>
          </>
        )}

        {branch.isRemote && (
          <>
            <MenuItem
              icon={<Download className="w-3.5 h-3.5 text-blue-600" />}
              label={t('repo:sidebar.branchMenu.pullRemote', { name: branch.name })}
              onClick={() => {
                onClose();
                void confirmDialog({
                  title: t('repo:toolbar.pull'),
                  message: t('repo:sidebar.branchMenu.confirmPullRemote', {
                    remote: remoteName,
                    remoteBranch: remoteBranchShort,
                    current: currentBranchName,
                  }),
                  confirmText: t('repo:toolbar.pull'),
                }).then((ok) => {
                  if (ok) void doPull(remoteName, remoteBranchShort, false);
                });
              }}
            />
            <MenuItem
              icon={<RefreshCw className="w-3.5 h-3.5 text-purple-600" />}
              label={t('repo:sidebar.branchMenu.pullRemoteRebase', { name: branch.name })}
              onClick={() => {
                onClose();
                void confirmDialog({
                  title: t('repo:toolbar.pull'),
                  message: t('repo:sidebar.branchMenu.confirmPullRemoteRebase', {
                    remote: remoteName,
                    remoteBranch: remoteBranchShort,
                    current: currentBranchName,
                  }),
                  confirmText: t('repo:toolbar.pull'),
                }).then((ok) => {
                  if (ok) void doPull(remoteName, remoteBranchShort, true);
                });
              }}
            />
          </>
        )}

        {/* 3. Merge & Rebase */}
        {!branch.isCurrent && (
          <>
            <MenuSeparator />
            <MenuItem
              icon={<GitMerge className="w-3.5 h-3.5 text-blue-600" />}
              label={t('repo:sidebar.branchMenu.merge', { name: branch.name })}
              onClick={() => {
                onClose();
                void confirmDialog({
                  title: t('repo:dialogs.branch.merge'),
                  message: t('repo:dialogs.branch.confirmMerge', {
                    source: branch.name,
                    target: currentBranchName,
                  }),
                  confirmText: t('repo:dialogs.branch.merge'),
                }).then((ok) => {
                  if (ok) void mergeBranch(branch.name, false);
                });
              }}
            />
            <MenuItem
              icon={<RefreshCw className="w-3.5 h-3.5 text-teal-600" />}
              label={t('repo:sidebar.branchMenu.rebase', { name: branch.name })}
              onClick={() => {
                onClose();
                void confirmDialog({
                  title: t('repo:toolbar.branch'),
                  message: t('repo:sidebar.branchMenu.confirmRebase', {
                    current: currentBranchName,
                    target: branch.name,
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
                      branch.name,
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
          </>
        )}

        <MenuSeparator />

        {/* 4. Reset / Rename / Delete */}
        {branch.isRemote && (
          <MenuItem
            icon={<RotateCcw className="w-3.5 h-3.5 text-amber-600" />}
            label={t('repo:sidebar.branchMenu.resetRemote', { current: currentBranchName, target: branch.name })}
            disabled={executingCmd || !branches.some((b) => b.isCurrent && !b.isRemote)}
            onClick={() => {
              onClose();
              useRepoStore.getState().openRemoteReset(branch.name);
            }}
          />
        )}
        {!branch.isRemote && (
          <>
            <MenuItem
              icon={<Edit2 className="w-3.5 h-3.5 text-gray-500" />}
              label={t('repo:sidebar.branchMenu.rename', { name: branch.name })}
              onClick={() => {
                onClose();
                setNameInput(branch.name);
                setPromptState({ kind: 'rename', branch });
              }}
            />
            <MenuItem
              icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
              label={t('repo:sidebar.branchMenu.deleteLocal', { name: branch.name })}
              disabled={branch.isCurrent}
              danger
              onClick={() => {
                onClose();
                void handleDeleteLocal(branch.name);
              }}
            />
          </>
        )}

        {branch.isRemote && (
          <MenuItem
            icon={<Globe className="w-3.5 h-3.5 text-rose-500" />}
            label={t('repo:sidebar.branchMenu.deleteRemote', { name: branch.name })}
            danger
            onClick={() => {
              onClose();
              void confirmDialog({
                title: t('repo:sidebar.branchMenu.deleteRemote', { name: branch.name }),
                message: t('repo:sidebar.branchMenu.confirmDeleteRemote', {
                  name: branch.name,
                }),
                confirmText: t('common:actions.delete'),
                danger: true,
              }).then((ok) => {
                if (ok) void deleteRemoteBranch(remoteName, remoteBranchShort);
              });
            }}
          />
        )}

        <MenuSeparator />

        <MenuItem
          icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
          label={t('repo:sidebar.branchMenu.copyName')}
          onClick={() => void handleCopyName(branch.name)}
        />
      </div>,
      document.body
    );
  };

  const renderPromptModal = () => {
    if (!promptState) return null;
    const isNew = promptState.kind === 'new';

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
              {isNew ? (
                <GitBranch className="w-4 h-4 text-teal-600" />
              ) : (
                <Edit2 className="w-4 h-4 text-teal-600" />
              )}
              <span>
                {isNew
                  ? t('repo:sidebar.branchPrompt.newTitle', {
                      source: promptState.sourceBranch.name,
                    })
                  : t('repo:sidebar.branchPrompt.renameTitle', {
                      name: promptState.branch.name,
                    })}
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
                {isNew
                  ? t('repo:sidebar.branchPrompt.newLabel')
                  : t('repo:sidebar.branchPrompt.renameLabel')}
              </label>
              <input
                type="text"
                autoFocus
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder={t('repo:sidebar.branchPrompt.newPlaceholder')}
                className="w-full h-8 px-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
              />
            </div>

            {isNew && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkoutNew}
                  onChange={(e) => setCheckoutNew(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span className="text-gray-700 dark:text-gray-300">
                  {t('repo:sidebar.branchPrompt.checkoutNew')}
                </span>
              </label>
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
                disabled={executingCmd || !nameInput.trim()}
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold disabled:opacity-50"
              >
                {isNew
                  ? t('repo:sidebar.branchPrompt.newSubmit')
                  : t('repo:sidebar.branchPrompt.renameSubmit')}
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
      <span title={label} className="truncate flex-1">{label}</span>
    </button>
  );
}

function MenuSeparator() {
  return <div className="my-1 border-t border-gray-100 dark:border-gray-800" />;
}
