import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { FileRow } from './FileStatusView';
import { FileContextMenu, type FileContextTarget } from './FileContextMenu';
import { FileHistoryModal } from './dialogs/FileHistoryModal';
import { FlaggedFiles } from './FlaggedFiles';
import { Tooltip } from '../common/Tooltip';
import { Archive, GitCommit, Minus, Plus, RotateCcw } from 'lucide-react';

export function UncommittedGraphPanel() {
  const { t } = useTranslation('repo');
  const {
    currentRepoPath,
    files,
    selectedFilePath,
    selectedFileStaged,
    selectFile,
    stageFile,
    unstageFile,
    discardFile,
    discardFiles,
    ignoreFile,
    stageAll,
    unstageAll,
    setViewMode,
    openStashModal,
  } = useRepoStore(
    useShallow((s) => ({
      currentRepoPath: s.currentRepoPath,
      files: s.files,
      selectedFilePath: s.selectedFilePath,
      selectedFileStaged: s.selectedFileStaged,
      selectFile: s.selectFile,
      stageFile: s.stageFile,
      unstageFile: s.unstageFile,
      discardFile: s.discardFile,
      discardFiles: s.discardFiles,
      ignoreFile: s.ignoreFile,
      stageAll: s.stageAll,
      unstageAll: s.unstageAll,
      setViewMode: s.setViewMode,
      openStashModal: s.openStashModal,
    }))
  );

  const [contextTarget, setContextTarget] = useState<FileContextTarget | null>(null);
  const [historyFilePath, setHistoryFilePath] = useState<string | null>(null);
  const [flagsPath, setFlagsPath] = useState<string | null>(null);

  const stagedFiles = files.filter((f) => f.isStaged);
  const unstagedFiles = files.filter((f) => !f.isStaged);
  const conflictedCount = files.filter((f) => f.status === 'conflicted').length;

  const handleDiscard = async (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    const shouldConfirm = useWorkspaceStore.getState().settings.confirmBeforeDiscard;
    if (shouldConfirm) {
      const ok = await confirmDialog({
        title: t('fileStatus.discardTooltip'),
        message: t('fileStatus.confirmDiscard', { path }),
        danger: true,
      });
      if (!ok) return;
    }
    void discardFile(path);
  };

  const handleDiscardAllUnstaged = async () => {
    if (unstagedFiles.length === 0) return;
    const ok = await confirmDialog({
      title: t('graph.uncommitted.confirmDiscardAllTitle'),
      message: t('graph.uncommitted.confirmDiscardAllMsg', { count: unstagedFiles.length }),
      danger: true,
    });
    if (!ok) return;
    await discardFiles(unstagedFiles.map((f) => f.path));
  };

  const handleIgnore = async (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    const ok = await confirmDialog({
      title: t('fileStatus.ignoreTooltip'),
      message: t('fileStatus.confirmIgnore', { path }),
    });
    if (!ok) return;
    void ignoreFile(path);
  };

  const openPanelContext = (e: React.MouseEvent, staged: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    setContextTarget({
      kind: 'panel',
      staged,
      x: e.clientX,
      y: e.clientY,
    });
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Uncommitted Summary Header + Quick Actions */}
      <div className="p-3 border-b border-gray-200 dark:border-gray-800 space-y-2 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-bold text-xs text-gray-900 dark:text-gray-100 leading-snug">
              {t('graph.uncommitted.summary')}
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
              {t('graph.uncommitted.doubleClickHint')}
            </p>
          </div>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold shrink-0">
            {t('graph.uncommitted.badge')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
            {t('graph.uncommitted.stagedBadge', { count: stagedFiles.length })}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300">
            {t('graph.uncommitted.unstagedBadge', { count: unstagedFiles.length })}
          </span>
          {conflictedCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300">
              {t('graph.uncommitted.conflictedBadge', { count: conflictedCount })}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Tooltip content={t('graph.uncommitted.goCommitTooltip')}>
            <button
              type="button"
              onClick={() => setViewMode('status')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
            >
              <GitCommit className="w-3 h-3" />
              <span>{t('graph.uncommitted.goCommitButton')}</span>
            </button>
          </Tooltip>

          <Tooltip content={t('graph.uncommitted.stashTooltip')}>
            <button
              type="button"
              onClick={() => openStashModal()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-teal-500 hover:text-teal-600 dark:hover:text-teal-400 transition-colors"
            >
              <Archive className="w-3 h-3" />
              <span>{t('graph.uncommitted.stashButton')}</span>
            </button>
          </Tooltip>

          {unstagedFiles.length > 0 && (
            <Tooltip content={t('graph.uncommitted.discardAllTooltip')}>
              <button
                type="button"
                onClick={() => void handleDiscardAllUnstaged()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-rose-600 dark:text-rose-400 hover:border-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t('graph.uncommitted.discardAllButton')}</span>
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Grouped Staged + Unstaged Files */}
      <div className="flex-1 overflow-y-auto divide-y divide-gray-200 dark:divide-gray-800">
        {/* Staged Section */}
        <div onContextMenu={(e) => openPanelContext(e, true)}>
          <div className="px-3 py-1.5 bg-gray-100/70 dark:bg-gray-900 text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center justify-between sticky top-0 z-10 border-b border-gray-200/70 dark:border-gray-800">
            <span>
              {t('fileStatus.stagedChanges')} ({stagedFiles.length})
            </span>
            {stagedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => void unstageAll()}
                className="inline-flex items-center gap-0.5 text-gray-500 hover:text-gray-900 dark:hover:text-gray-100 font-medium normal-case"
                title={t('fileStatus.unstageAll')}
              >
                <Minus className="w-3 h-3" />
                <span>{t('fileStatus.unstageAll')}</span>
              </button>
            )}
          </div>
          {stagedFiles.length > 0 ? (
            <div className="p-1.5 space-y-0.5">
              {stagedFiles.map((file) => (
                <FileRow
                  key={`staged-${file.path}`}
                  file={file}
                  isSelected={selectedFilePath === file.path && selectedFileStaged}
                  onClick={() => void selectFile(file.path, true)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void selectFile(file.path, true);
                    setContextTarget({
                      kind: 'file',
                      file,
                      staged: true,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  onAction={() => void unstageFile(file.path)}
                  actionType="unstage"
                />
              ))}
            </div>
          ) : (
            <div className="px-3 py-2 text-[11px] text-gray-400">
              {t('fileStatus.noStaged')}
            </div>
          )}
        </div>

        {/* Unstaged Section */}
        <div onContextMenu={(e) => openPanelContext(e, false)}>
          <div className="px-3 py-1.5 bg-gray-100/70 dark:bg-gray-900 text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center justify-between sticky top-0 z-10 border-b border-gray-200/70 dark:border-gray-800">
            <span>
              {t('fileStatus.unstagedChanges')} ({unstagedFiles.length})
            </span>
            {unstagedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => void stageAll()}
                className="inline-flex items-center gap-0.5 text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium normal-case"
                title={t('fileStatus.stageAll')}
              >
                <Plus className="w-3 h-3" />
                <span>{t('fileStatus.stageAll')}</span>
              </button>
            )}
          </div>
          {unstagedFiles.length > 0 ? (
            <div className="p-1.5 space-y-0.5">
              {unstagedFiles.map((file) => (
                <FileRow
                  key={`unstaged-${file.path}`}
                  file={file}
                  isSelected={selectedFilePath === file.path && !selectedFileStaged}
                  onClick={() => void selectFile(file.path, false)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void selectFile(file.path, false);
                    setContextTarget({
                      kind: 'file',
                      file,
                      staged: false,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  onAction={() => void stageFile(file.path)}
                  onDiscard={(e) => void handleDiscard(e, file.path)}
                  onIgnore={(e) => void handleIgnore(e, file.path)}
                  actionType="stage"
                />
              ))}
            </div>
          ) : (
            <div className="px-3 py-2 text-[11px] text-gray-400">
              {t('fileStatus.noUnstaged')}
            </div>
          )}
        </div>
      </div>

      {currentRepoPath && (
        <FlaggedFiles
          key={currentRepoPath}
          repoPath={currentRepoPath}
          open={flagsPath === currentRepoPath}
          onToggle={() => setFlagsPath(flagsPath === currentRepoPath ? null : currentRepoPath)}
        />
      )}

      {currentRepoPath && (
        <FileContextMenu
          target={contextTarget}
          repoPath={currentRepoPath}
          checkedPaths={new Set()}
          unstagedFiles={unstagedFiles}
          stagedCount={stagedFiles.length}
          unstagedCount={unstagedFiles.length}
          onClearChecked={() => {}}
          onFlagged={() => setFlagsPath(currentRepoPath)}
          onOpenFileHistory={(path) => setHistoryFilePath(path)}
          onClose={() => setContextTarget(null)}
        />
      )}

      <FileHistoryModal
        repoPath={currentRepoPath}
        filePath={historyFilePath}
        onClose={() => setHistoryFilePath(null)}
      />
    </div>
  );
}
