import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { DiffViewer } from './DiffViewer';
import { FileContextMenu, type FileContextTarget } from './FileContextMenu';
import { FlaggedFiles } from './FlaggedFiles';
import { SplitResizer, usePersistentSplit } from './SplitResizer';
import { FileHistoryModal } from './dialogs/FileHistoryModal';
import { Plus, Minus, RotateCcw, GitCommit, EyeOff, CheckSquare, FolderGit2 } from 'lucide-react';
import type { FileChange } from '../../types';

export function FileStatusView() {
  const { t } = useTranslation('repo');
  const {
    currentRepoPath,
    files,
    selectedFilePath,
    selectedFileStaged,
    selectFile,
    stageFile,
    stageFiles,
    unstageFile,
    discardFile,
    ignoreFile,
    stageAll,
    unstageAll,
    commitSummary,
    setCommitSummary,
    commitDescription,
    setCommitDescription,
    amend,
    setAmend,
    pushAfterCommit,
    setPushAfterCommit,
    commitChanges,
    isCommitting,
  } = useRepoStore(
    useShallow((s) => ({
      currentRepoPath: s.currentRepoPath,
      files: s.files,
      selectedFilePath: s.selectedFilePath,
      selectedFileStaged: s.selectedFileStaged,
      selectFile: s.selectFile,
      stageFile: s.stageFile,
      stageFiles: s.stageFiles,
      unstageFile: s.unstageFile,
      discardFile: s.discardFile,
      ignoreFile: s.ignoreFile,
      stageAll: s.stageAll,
      unstageAll: s.unstageAll,
      commitSummary: s.commitSummary,
      setCommitSummary: s.setCommitSummary,
      commitDescription: s.commitDescription,
      setCommitDescription: s.setCommitDescription,
      amend: s.amend,
      setAmend: s.setAmend,
      pushAfterCommit: s.pushAfterCommit,
      setPushAfterCommit: s.setPushAfterCommit,
      commitChanges: s.commitChanges,
      isCommitting: s.isCommitting,
    }))
  );

  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());
  const [flagsPath, setFlagsPath] = useState<string | null>(null);
  const [contextTarget, setContextTarget] = useState<FileContextTarget | null>(null);
  const [historyFilePath, setHistoryFilePath] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listsRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxLeftWidth = containerWidth > 0 ? Math.max(260, containerWidth - 280) : 700;
  const {
    size: leftWidth,
    setSize: setLeftWidth,
    reset: resetLeftWidth,
  } = usePersistentSplit({
    storageKey: 'gittree.split.fileStatusLeftWidth',
    defaultSize: 336,
    minSize: 240,
    maxSize: maxLeftWidth,
  });

  const {
    size: stagedPct,
    setSize: setStagedPct,
    reset: resetStagedPct,
  } = usePersistentSplit({
    storageKey: 'gittree.split.fileStatusStagedPct',
    defaultSize: 45,
    minSize: 20,
    maxSize: 80,
  });

  const stagedFiles = files.filter((f) => f.isStaged);
  const unstagedFiles = files.filter((f) => !f.isStaged);

  const toggleChecked = (path: string) => {
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleBatchStage = async () => {
    const targets = unstagedFiles
      .filter((f) => checkedPaths.has(f.path))
      .map((f) => f.path);
    if (targets.length === 0) return;
    await stageFiles(targets);
    setCheckedPaths(new Set());
  };

  const handleKeyDownCommit = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void commitChanges();
    }
  };

  const handleDiscard = async (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    const shouldConfirm = useWorkspaceStore.getState().settings.confirmBeforeDiscard;
    if (!shouldConfirm) {
      void discardFile(path);
      return;
    }
    const ok = await confirmDialog({
      title: t('fileStatus.discardTooltip'),
      message: t('fileStatus.confirmDiscard', { path }),
      danger: true,
    });
    if (ok) {
      void discardFile(path);
    }
  };

  const handleIgnore = async (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    const ok = await confirmDialog({
      title: t('fileStatus.ignoreTooltip'),
      message: t('fileStatus.confirmIgnore', { path }),
    });
    if (ok) {
      void ignoreFile(path);
    }
  };

  const openFileContext = (e: React.MouseEvent, file: FileChange, staged: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    void selectFile(file.path, staged);
    setContextTarget({
      kind: 'file',
      file,
      staged,
      x: e.clientX,
      y: e.clientY,
    });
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
    <div ref={containerRef} className="flex-1 flex overflow-hidden">
      {/* Left Column: Staged and Unstaged file lists */}
      <div
        style={{ width: `${leftWidth}px` }}
        className="flex flex-col bg-white dark:bg-gray-900 select-none shrink-0"
      >
        <div ref={listsRef} className="flex-1 flex flex-col min-h-0">
          {/* Upper Half: Staged Changes */}
          <div style={{ height: `${stagedPct}%` }} className="flex flex-col min-h-0 shrink-0">
          <div className="h-8 px-3 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
            <div className="flex items-center gap-1.5">
              <span>{t('fileStatus.stagedChanges')}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300 font-bold">
                {stagedFiles.length}
              </span>
            </div>
            {stagedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => void unstageAll()}
                className="text-[11px] text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium"
              >
                {t('fileStatus.unstageAll')}
              </button>
            )}
          </div>

          <div
            onContextMenu={(e) => openPanelContext(e, true)}
            className="flex-1 overflow-y-auto p-1.5 space-y-0.5"
          >
            {stagedFiles.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">
                {t('fileStatus.noStaged')}
              </div>
            ) : (
              stagedFiles.map((file) => (
                <FileRow
                  key={`staged-${file.path}`}
                  file={file}
                  isSelected={selectedFilePath === file.path && selectedFileStaged}
                  onClick={() => void selectFile(file.path, true)}
                  onContextMenu={(e) => openFileContext(e, file, true)}
                  onAction={() => void unstageFile(file.path)}
                  actionType="unstage"
                />
              ))
            )}
          </div>
          </div>

          <SplitResizer
            orientation="horizontal"
            onDragDelta={(delta) => {
              const totalH = listsRef.current?.clientHeight || 400;
              setStagedPct((p) => p + (delta / totalH) * 100);
            }}
            onReset={resetStagedPct}
          />

          {/* Lower Half: Unstaged Changes */}
          <div className="flex-1 flex flex-col min-h-0">
          <div className="h-8 px-3 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
            <div className="flex items-center gap-1.5">
              <span>{t('fileStatus.unstagedChanges')}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold">
                {unstagedFiles.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {checkedPaths.size > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBatchStage()}
                  className="text-[11px] text-blue-600 hover:text-blue-700 dark:text-blue-400 font-medium inline-flex items-center gap-0.5"
                >
                  <CheckSquare className="w-3 h-3" />
                  <span>{t('fileStatus.stageSelected', { count: checkedPaths.size })}</span>
                </button>
              )}
              {unstagedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => void stageAll()}
                  className="text-[11px] text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium"
                >
                  {t('fileStatus.stageAll')}
                </button>
              )}
            </div>
          </div>

          <div
            onContextMenu={(e) => openPanelContext(e, false)}
            className="flex-1 overflow-y-auto p-1.5 space-y-0.5"
          >
            {unstagedFiles.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">
                {t('fileStatus.noUnstaged')}
              </div>
            ) : (
              unstagedFiles.map((file) => (
                <FileRow
                  key={`unstaged-${file.path}`}
                  file={file}
                  isSelected={selectedFilePath === file.path && !selectedFileStaged}
                  checked={checkedPaths.has(file.path)}
                  onToggleCheck={() => toggleChecked(file.path)}
                  onClick={() => void selectFile(file.path, false)}
                  onContextMenu={(e) => openFileContext(e, file, false)}
                  onAction={() => void stageFile(file.path)}
                  onDiscard={(e) => handleDiscard(e, file.path)}
                  onIgnore={(e) => handleIgnore(e, file.path)}
                  actionType="stage"
                />
              ))
            )}
          </div>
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

        {/* Bottom Commit Box */}
        <div className="border-t border-gray-200 dark:border-gray-800 p-3 bg-gray-50/50 dark:bg-gray-950/40 space-y-2">
          <input
            type="text"
            value={commitSummary}
            onChange={(e) => setCommitSummary(e.target.value)}
            onKeyDown={handleKeyDownCommit}
            placeholder={t('fileStatus.summaryPlaceholder')}
            className="w-full h-8 px-2.5 text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md outline-none focus:border-teal-500 font-medium"
          />

          <textarea
            rows={2}
            value={commitDescription}
            onChange={(e) => setCommitDescription(e.target.value)}
            onKeyDown={handleKeyDownCommit}
            placeholder={t('fileStatus.descriptionPlaceholder')}
            className="w-full p-2 text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md outline-none focus:border-teal-500 resize-none"
          />

          <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={amend}
                  onChange={(e) => setAmend(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span>{t('fileStatus.amend')}</span>
              </label>

              <label className="inline-flex items-center gap-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pushAfterCommit}
                  onChange={(e) => setPushAfterCommit(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span>{t('fileStatus.pushAfterCommit')}</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void commitChanges()}
              disabled={isCommitting || (!commitSummary.trim() && !amend)}
              className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-md font-semibold flex items-center gap-1 shadow-xs transition-colors disabled:opacity-50"
              title={t('fileStatus.commitTooltip')}
            >
              <GitCommit className="w-3.5 h-3.5" />
              <span>
                {isCommitting ? t('fileStatus.committing') : t('fileStatus.commitButton')}
              </span>
            </button>
          </div>
        </div>
      </div>

      <SplitResizer
        orientation="vertical"
        onDragDelta={(delta) => setLeftWidth((w) => w + delta)}
        onReset={resetLeftWidth}
      />

      {/* Right Column: Diff Viewer */}
      <DiffViewer />

      {/* Custom SourceTree-aligned Context Menu */}
      {currentRepoPath && (
        <FileContextMenu
          target={contextTarget}
          repoPath={currentRepoPath}
          checkedPaths={checkedPaths}
          unstagedFiles={unstagedFiles}
          stagedCount={stagedFiles.length}
          unstagedCount={unstagedFiles.length}
          onClearChecked={() => setCheckedPaths(new Set())}
          onFlagged={path => {
            setCheckedPaths(prev => {
              const next = new Set(prev);
              next.delete(path);
              return next;
            });
            setFlagsPath(currentRepoPath);
          }}
          onOpenFileHistory={(path) => setHistoryFilePath(path)}
          onClose={() => setContextTarget(null)}
        />
      )}

      {/* Single-file Commit History Modal */}
      <FileHistoryModal
        repoPath={currentRepoPath}
        filePath={historyFilePath}
        onClose={() => setHistoryFilePath(null)}
      />
    </div>
  );
}

export function FileRow({
  file,
  isSelected,
  checked,
  onToggleCheck,
  onClick,
  onContextMenu,
  onAction,
  onDiscard,
  onIgnore,
  actionType,
}: {
  file: FileChange;
  isSelected: boolean;
  checked?: boolean;
  onToggleCheck?: () => void;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onAction: () => void;
  onDiscard?: (e: React.MouseEvent) => void;
  onIgnore?: (e: React.MouseEvent) => void;
  actionType: 'stage' | 'unstage';
}) {
  const { t } = useTranslation('repo');

  const statusColor =
    file.status === 'conflicted'
      ? 'text-rose-600 dark:text-rose-400 font-extrabold'
      : file.status === 'added'
      ? 'text-emerald-600 dark:text-emerald-400 font-bold'
      : file.status === 'deleted'
      ? 'text-rose-600 dark:text-rose-400 font-bold'
      : file.status === 'untracked'
      ? 'text-gray-400'
      : 'text-amber-600 dark:text-amber-400 font-bold';

  const statusBadge =
    file.status === 'conflicted'
      ? '!'
      : file.status === 'added'
      ? 'A'
      : file.status === 'deleted'
      ? 'D'
      : file.status === 'renamed'
      ? 'R'
      : file.status === 'untracked'
      ? '?'
      : 'M';

  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={`group flex items-center justify-between px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
        isSelected
          ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-100 font-medium'
          : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
      }`}
    >
      <div className="flex items-center gap-1.5 truncate flex-1 min-w-0">
        {onToggleCheck && (
          <input
            type="checkbox"
            checked={Boolean(checked)}
            onChange={onToggleCheck}
            onClick={(e) => e.stopPropagation()}
            className="w-3 h-3 rounded border-gray-300 text-teal-600 shrink-0"
          />
        )}
        <span className={`w-3.5 text-center font-mono text-[10px] shrink-0 ${statusColor}`}>
          {statusBadge}
        </span>
        {file.isSubmodule && (
          <FolderGit2 className="w-3 h-3 shrink-0 text-violet-500" aria-label={t('fileStatus.submodule')} />
        )}
        <span className="truncate text-[11px]" title={file.path}>
          {file.path}
        </span>
      </div>

      <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
        {onIgnore && (
          <button
            type="button"
            onClick={onIgnore}
            className="p-0.5 hover:text-gray-900 dark:hover:text-white rounded"
            title={t('fileStatus.ignoreTooltip')}
          >
            <EyeOff className="w-3 h-3" />
          </button>
        )}
        {onDiscard && (
          <button
            type="button"
            onClick={onDiscard}
            className="p-0.5 hover:text-rose-600 rounded"
            title={t('fileStatus.discardTooltip')}
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAction();
          }}
          className="p-0.5 hover:text-teal-600 rounded"
          title={
            actionType === 'stage' ? t('fileStatus.stageTooltip') : t('fileStatus.unstageTooltip')
          }
        >
          {actionType === 'stage' ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
        </button>
      </div>
    </div>
  );
}
