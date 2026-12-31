import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Plus,
  Minus,
  RotateCcw,
  Ban,
  EyeOff,
  Trash2,
  History,
  Copy,
  FolderOpen,
  ExternalLink,
  ChevronRight,
  GitMerge,
  RefreshCw,
  CheckSquare,
  CheckCheck,
} from 'lucide-react';
import type { FileChange, IndexFlag } from '../../types';
import { flagNames, updateIndexFlag } from './IndexFlagActions';
import { tauriApi } from '../../lib/tauri';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useShallow } from 'zustand/react/shallow';
import { confirmDialog } from '../../stores/useConfirmStore';

export type FileContextTarget =
  | {
      kind: 'file';
      file: FileChange;
      staged: boolean;
      x: number;
      y: number;
    }
  | {
      kind: 'panel';
      staged: boolean;
      x: number;
      y: number;
    };

interface FileContextMenuProps {
  target: FileContextTarget | null;
  repoPath: string;
  checkedPaths: Set<string>;
  unstagedFiles: FileChange[];
  stagedCount: number;
  unstagedCount: number;
  onClearChecked: () => void;
  onFlagged: (path: string) => void;
  onOpenFileHistory: (filePath: string) => void;
  onClose: () => void;
}

type SubmenuKey = 'ignore' | 'conflict' | 'copy' | 'flags' | null;

function parsePathMeta(filePath: string) {
  const parts = filePath.split('/');
  const baseName = parts[parts.length - 1] || filePath;
  const parentDir = parts.length > 1 ? parts.slice(0, -1).join('/') : null;
  const dotIdx = baseName.lastIndexOf('.');
  const extension = dotIdx > 0 && dotIdx < baseName.length - 1 ? baseName.slice(dotIdx) : null;
  return { baseName, parentDir, extension };
}

export function FileContextMenu({
  target,
  repoPath,
  checkedPaths,
  unstagedFiles,
  stagedCount,
  unstagedCount,
  onClearChecked,
  onFlagged,
  onOpenFileHistory,
  onClose,
}: FileContextMenuProps) {
  const { t } = useTranslation('repo');
  const {
    stageFile,
    stageFiles,
    stageAll,
    unstageFile,
    unstageAll,
    discardFile,
    discardFiles,
    stopTrackingFile,
    deleteDiskFile,
    resolveConflict,
    ignoreFile,
    loadRepoData,
  } = useRepoStore(
    useShallow((s) => ({
      stageFile: s.stageFile,
      stageFiles: s.stageFiles,
      stageAll: s.stageAll,
      unstageFile: s.unstageFile,
      unstageAll: s.unstageAll,
      discardFile: s.discardFile,
      discardFiles: s.discardFiles,
      stopTrackingFile: s.stopTrackingFile,
      deleteDiskFile: s.deleteDiskFile,
      resolveConflict: s.resolveConflict,
      ignoreFile: s.ignoreFile,
      loadRepoData: s.loadRepoData,
    }))
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [openSubmenu, setOpenSubmenu] = useState<SubmenuKey>(null);
  const [flipSubmenuLeft, setFlipSubmenuLeft] = useState(false);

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
    setFlipSubmenuLeft(left + rect.width + 210 > window.innerWidth - margin);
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

  const checkedUnstagedPaths = useMemo(
    () => unstagedFiles.filter((f) => checkedPaths.has(f.path)).map((f) => f.path),
    [unstagedFiles, checkedPaths]
  );

  if (!target) return null;

  const copyToClipboard = async (text: string) => {
    onClose();
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('toast.copiedPath'));
    } catch (e: unknown) {
      toast.error(t('toast.copyPathFailed', { error: String(e) }));
    }
  };

  const handleRevealInFinder = async (filePath: string) => {
    onClose();
    try {
      await tauriApi.revealFileInFinder(repoPath, filePath);
    } catch (e: unknown) {
      toast.error(t('toast.revealFailed', { error: String(e) }));
    }
  };

  const handleOpenFile = async (filePath: string) => {
    onClose();
    try {
      await tauriApi.openRepoFile(repoPath, filePath);
    } catch (e: unknown) {
      toast.error(t('toast.openFileFailed', { error: String(e) }));
    }
  };

  const renderPanelMenu = (staged: boolean) => (
    <>
      {staged ? (
        <MenuItem
          icon={<Minus className="w-3.5 h-3.5 text-teal-600" />}
          label={t('fileStatus.contextMenu.unstageAll')}
          disabled={stagedCount === 0}
          onClick={() => {
            onClose();
            void unstageAll();
          }}
        />
      ) : (
        <MenuItem
          icon={<Plus className="w-3.5 h-3.5 text-teal-600" />}
          label={t('fileStatus.contextMenu.stageAll')}
          disabled={unstagedCount === 0}
          onClick={() => {
            onClose();
            void stageAll();
          }}
        />
      )}
      <MenuSeparator />
      <MenuItem
        icon={<RefreshCw className="w-3.5 h-3.5 text-gray-500" />}
        label={t('fileStatus.contextMenu.refreshStatus')}
        onClick={() => {
          onClose();
          void loadRepoData();
        }}
      />
    </>
  );

  const renderFileMenu = (file: FileChange, staged: boolean) => {
    const { baseName, parentDir, extension } = parsePathMeta(file.path);
    const isDeleted = file.status === 'deleted';
    const isUntracked = file.status === 'untracked';
    const isConflicted = file.status === 'conflicted';
    const showBatchForChecked =
      !staged && checkedUnstagedPaths.length > 1 && checkedPaths.has(file.path);
    const normalizedRoot = repoPath.replace(/[\\/]+$/, '');
    const fullPath = `${normalizedRoot}/${file.path}`;

    const confirmAndIgnore = async (pattern: string) => {
      onClose();
      const ok = await confirmDialog({
        title: t('fileStatus.ignoreTooltip'),
        message: t('fileStatus.confirmIgnore', { path: pattern }),
      });
      if (ok) {
        void ignoreFile(pattern);
      }
    };

    const submenuAnchorClass = flipSubmenuLeft ? 'right-full mr-1' : 'left-full ml-1';

    const canFlag = !staged && file.status === 'modified' && !file.isSubmodule
      && !useRepoStore.getState().files.some(item => item.path === file.path && item.isStaged);
    const mark = async (flag: IndexFlag) => {
      onClose();
      const title = t('flaggedFiles.set', { flag: flagNames[flag] });
      const ok = await confirmDialog({
        title, confirmText: title,
        message: t(`flaggedFiles.${flag}` as const, { path: file.path }),
      });
      if (ok && await updateIndexFlag(repoPath, file.path, flag, true)) {
        onFlagged(file.path);
      }
    };

    return (
      <>
        {/* 1. Stage / Unstage */}
        {staged ? (
          <>
            <MenuItem
              icon={<Minus className="w-3.5 h-3.5 text-teal-600" />}
              label={t('fileStatus.contextMenu.unstage')}
              onClick={() => {
                onClose();
                void unstageFile(file.path);
              }}
            />
            {stagedCount > 1 && (
              <MenuItem
                icon={<Minus className="w-3.5 h-3.5 text-gray-500" />}
                label={t('fileStatus.contextMenu.unstageAll')}
                onClick={() => {
                  onClose();
                  void unstageAll();
                }}
              />
            )}
          </>
        ) : (
          <>
            <MenuItem
              icon={<Plus className="w-3.5 h-3.5 text-teal-600" />}
              label={t('fileStatus.contextMenu.stage')}
              onClick={() => {
                onClose();
                void stageFile(file.path);
              }}
            />
            {showBatchForChecked && (
              <MenuItem
                icon={<CheckSquare className="w-3.5 h-3.5 text-blue-600" />}
                label={t('fileStatus.contextMenu.stageSelected', {
                  count: checkedUnstagedPaths.length,
                })}
                onClick={() => {
                  onClose();
                  void stageFiles(checkedUnstagedPaths).then(onClearChecked);
                }}
              />
            )}
          </>
        )}

        <MenuSeparator />

        {/* 2. Discard / Stop Tracking / Delete Disk File */}
        {!staged && (
          <>
            <MenuItem
              icon={<RotateCcw className="w-3.5 h-3.5 text-rose-500" />}
              label={
                isUntracked
                  ? t('fileStatus.contextMenu.removeUntracked')
                  : t('fileStatus.contextMenu.discard')
              }
              danger
              onClick={() => {
                onClose();
                if (!useWorkspaceStore.getState().settings.confirmBeforeDiscard) {
                  void discardFile(file.path);
                  return;
                }
                void confirmDialog({
                  title: t('fileStatus.discardTooltip'),
                  message: t('fileStatus.confirmDiscard', { path: file.path }),
                  danger: true,
                }).then((ok) => {
                  if (ok) void discardFile(file.path);
                });
              }}
            />
            {showBatchForChecked && (
              <MenuItem
                icon={<RotateCcw className="w-3.5 h-3.5 text-rose-500" />}
                label={t('fileStatus.contextMenu.discardSelected', {
                  count: checkedUnstagedPaths.length,
                })}
                danger
                onClick={() => {
                  onClose();
                  void confirmDialog({
                    title: t('fileStatus.discardTooltip'),
                    message: t('fileStatus.confirmDiscardBatch', {
                      count: checkedUnstagedPaths.length,
                    }),
                    danger: true,
                  }).then((ok) => {
                    if (ok) void discardFiles(checkedUnstagedPaths).then(onClearChecked);
                  });
                }}
              />
            )}
          </>
        )}

        {!isUntracked && (
          <MenuItem
            icon={<Ban className="w-3.5 h-3.5 text-amber-600" />}
            label={t('fileStatus.contextMenu.stopTracking')}
            onClick={() => {
              onClose();
              void confirmDialog({
                title: t('fileStatus.contextMenu.stopTracking'),
                message: t('fileStatus.confirmStopTracking', { path: file.path }),
              }).then((ok) => {
                if (ok) void stopTrackingFile(file.path);
              });
            }}
          />
        )}

        {!isDeleted && (
          <MenuItem
            icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
            label={t('fileStatus.contextMenu.deleteFile')}
            danger
            onClick={() => {
              onClose();
              void confirmDialog({
                title: t('fileStatus.contextMenu.deleteFile'),
                message: t('fileStatus.confirmDeleteDisk', { path: file.path }),
                danger: true,
              }).then((ok) => {
                if (ok) void deleteDiskFile(file.path);
              });
            }}
          />
        )}

        {/* 3. Conflict Resolution Submenu */}
        {isConflicted && (
          <>
            <MenuSeparator />
            <div
              className="relative"
              onMouseEnter={() => setOpenSubmenu('conflict')}
              onMouseLeave={() => setOpenSubmenu(null)}
            >
              <SubmenuTrigger
                icon={<GitMerge className="w-3.5 h-3.5 text-rose-600" />}
                label={t('fileStatus.contextMenu.resolveConflictsSubmenu')}
                onClick={() => setOpenSubmenu((s) => (s === 'conflict' ? null : 'conflict'))}
              />
              {openSubmenu === 'conflict' && (
                <div
                  className={`absolute top-0 ${submenuAnchorClass} min-w-48 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
                >
                  <MenuItem
                    icon={<GitMerge className="w-3.5 h-3.5 text-teal-600" />}
                    label={t('fileStatus.contextMenu.resolveOurs')}
                    onClick={() => {
                      onClose();
                      void resolveConflict(file.path, 'ours');
                    }}
                  />
                  <MenuItem
                    icon={<GitMerge className="w-3.5 h-3.5 text-blue-600" />}
                    label={t('fileStatus.contextMenu.resolveTheirs')}
                    onClick={() => {
                      onClose();
                      void resolveConflict(file.path, 'theirs');
                    }}
                  />
                  <MenuSeparator />
                  <MenuItem
                    icon={<CheckCheck className="w-3.5 h-3.5 text-emerald-600" />}
                    label={t('fileStatus.contextMenu.markResolved')}
                    onClick={() => {
                      onClose();
                      void stageFile(file.path);
                    }}
                  />
                </div>
              )}
            </div>
          </>
        )}

        {canFlag && (
          <div className="relative" onMouseEnter={() => setOpenSubmenu('flags')}
            onMouseLeave={() => setOpenSubmenu(null)}>
            <SubmenuTrigger
              icon={<EyeOff size={14} className="text-gray-500" />}
              label={t('flaggedFiles.menu')}
              onClick={() => setOpenSubmenu('flags')}
            />
            {openSubmenu === 'flags' && (
              <div role="menu" className={`absolute top-0 ${flipSubmenuLeft ? 'right-full' : 'left-full'} min-w-48 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}>
                {(['skipWorktree', 'assumeUnchanged'] as const).map(flag => (
                  <MenuItem key={flag} icon={<EyeOff size={14} className="text-gray-500" />}
                    label={flagNames[flag]} onClick={() => void mark(flag)} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* 4. Ignore Submenu (exact file / extension / folder) */}
        {!staged && file.path !== '.gitignore' && (
          <div
            className="relative"
            onMouseEnter={() => setOpenSubmenu('ignore')}
            onMouseLeave={() => setOpenSubmenu(null)}
          >
            <SubmenuTrigger
              icon={<EyeOff className="w-3.5 h-3.5 text-gray-500" />}
              label={t('fileStatus.contextMenu.ignoreSubmenu')}
              onClick={() => setOpenSubmenu((s) => (s === 'ignore' ? null : 'ignore'))}
            />
            {openSubmenu === 'ignore' && (
              <div
                className={`absolute top-0 ${submenuAnchorClass} min-w-52 max-w-72 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
              >
                <MenuItem
                  icon={<EyeOff className="w-3.5 h-3.5 text-gray-500" />}
                  label={t('fileStatus.contextMenu.ignoreExact', { name: baseName })}
                  onClick={() => confirmAndIgnore(file.path)}
                />
                {extension && (
                  <MenuItem
                    icon={<EyeOff className="w-3.5 h-3.5 text-gray-500" />}
                    label={t('fileStatus.contextMenu.ignoreExtension', { ext: extension })}
                    onClick={() => confirmAndIgnore(`*${extension}`)}
                  />
                )}
                {parentDir && (
                  <MenuItem
                    icon={<EyeOff className="w-3.5 h-3.5 text-gray-500" />}
                    label={t('fileStatus.contextMenu.ignoreFolder', { dir: parentDir })}
                    onClick={() => confirmAndIgnore(`${parentDir}/`)}
                  />
                )}
              </div>
            )}
          </div>
        )}

        <MenuSeparator />

        {/* 5. Log Selected + Copy Path + Finder + Open */}
        {!isUntracked && (
          <MenuItem
            icon={<History className="w-3.5 h-3.5 text-blue-600" />}
            label={t('fileStatus.contextMenu.logSelected')}
            onClick={() => {
              onClose();
              onOpenFileHistory(file.path);
            }}
          />
        )}

        <div
          className="relative"
          onMouseEnter={() => setOpenSubmenu('copy')}
          onMouseLeave={() => setOpenSubmenu(null)}
        >
          <SubmenuTrigger
            icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
            label={t('fileStatus.contextMenu.copyPathSubmenu')}
            onClick={() => setOpenSubmenu((s) => (s === 'copy' ? null : 'copy'))}
          />
          {openSubmenu === 'copy' && (
            <div
              className={`absolute top-0 ${submenuAnchorClass} min-w-44 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
            >
              <MenuItem
                icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
                label={t('fileStatus.contextMenu.copyRelativePath')}
                onClick={() => void copyToClipboard(file.path)}
              />
              <MenuItem
                icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
                label={t('fileStatus.contextMenu.copyFullPath')}
                onClick={() => void copyToClipboard(fullPath)}
              />
            </div>
          )}
        </div>

        <MenuItem
          icon={<FolderOpen className="w-3.5 h-3.5 text-amber-600" />}
          label={t('fileStatus.contextMenu.revealInFinder')}
          onClick={() => void handleRevealInFinder(file.path)}
        />

        <MenuItem
          icon={<ExternalLink className="w-3.5 h-3.5 text-gray-500" />}
          label={t('fileStatus.contextMenu.openFile')}
          disabled={isDeleted}
          onClick={() => void handleOpenFile(file.path)}
        />
      </>
    );
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
      className="fixed z-50 min-w-52 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
    >
      {target.kind === 'file' ? renderFileMenu(target.file, target.staged) : renderPanelMenu(target.staged)}
    </div>,
    document.body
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
