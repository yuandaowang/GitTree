import React from 'react';
import { useRepoStore } from '../../stores/useRepoStore';
import { DiffViewer } from './DiffViewer';
import {
  Plus,
  Minus,
  RotateCcw,
  GitCommit,
} from 'lucide-react';
import type { FileChange } from '../../types';

export function FileStatusView() {
  const {
    files,
    selectedFilePath,
    selectedFileStaged,
    selectFile,
    stageFile,
    unstageFile,
    discardFile,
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
  } = useRepoStore();

  const stagedFiles = files.filter((f) => f.isStaged);
  const unstagedFiles = files.filter((f) => !f.isStaged);

  const handleKeyDownCommit = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void commitChanges();
    }
  };

  const handleDiscard = (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    if (window.confirm(`Discard all changes in "${path}"? This cannot be undone.`)) {
      void discardFile(path);
    }
  };

  return (
    <div className="flex-1 flex overflow-hidden">
      {/* Left Column: Staged and Unstaged file lists */}
      <div className="w-80 border-r border-gray-200 dark:border-gray-800 flex flex-col bg-white dark:bg-gray-900 select-none">
        {/* Upper Half: Staged Changes */}
        <div className="flex-1 flex flex-col border-b border-gray-200 dark:border-gray-800 min-h-0">
          <div className="h-8 px-3 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
            <div className="flex items-center gap-1.5">
              <span>Staged Changes</span>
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
                Unstage All
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {stagedFiles.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">No staged files</div>
            ) : (
              stagedFiles.map((file) => (
                <FileRow
                  key={`staged-${file.path}`}
                  file={file}
                  isSelected={selectedFilePath === file.path && selectedFileStaged}
                  onClick={() => void selectFile(file.path, true)}
                  onAction={() => void unstageFile(file.path)}
                  actionType="unstage"
                />
              ))
            )}
          </div>
        </div>

        {/* Lower Half: Unstaged Changes */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="h-8 px-3 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
            <div className="flex items-center gap-1.5">
              <span>Unstaged Changes</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold">
                {unstagedFiles.length}
              </span>
            </div>
            {unstagedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => void stageAll()}
                className="text-[11px] text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium"
              >
                Stage All
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {unstagedFiles.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">Working tree clean</div>
            ) : (
              unstagedFiles.map((file) => (
                <FileRow
                  key={`unstaged-${file.path}`}
                  file={file}
                  isSelected={selectedFilePath === file.path && !selectedFileStaged}
                  onClick={() => void selectFile(file.path, false)}
                  onAction={() => void stageFile(file.path)}
                  onDiscard={(e) => handleDiscard(e, file.path)}
                  actionType="stage"
                />
              ))
            )}
          </div>
        </div>

        {/* Bottom Commit Box */}
        <div className="border-t border-gray-200 dark:border-gray-800 p-3 bg-gray-50/50 dark:bg-gray-950/40 space-y-2">
          <input
            type="text"
            value={commitSummary}
            onChange={(e) => setCommitSummary(e.target.value)}
            onKeyDown={handleKeyDownCommit}
            placeholder="Commit summary (required)..."
            className="w-full h-8 px-2.5 text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md outline-none focus:border-teal-500 font-medium"
          />

          <textarea
            rows={2}
            value={commitDescription}
            onChange={(e) => setCommitDescription(e.target.value)}
            onKeyDown={handleKeyDownCommit}
            placeholder="Extended description (optional)..."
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
                <span>Amend</span>
              </label>

              <label className="inline-flex items-center gap-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pushAfterCommit}
                  onChange={(e) => setPushAfterCommit(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span>Push</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void commitChanges()}
              disabled={isCommitting || (!commitSummary.trim() && !amend)}
              className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-md font-semibold flex items-center gap-1 shadow-xs transition-colors disabled:opacity-50"
              title="Commit staged changes (⌘Enter)"
            >
              <GitCommit className="w-3.5 h-3.5" />
              <span>{isCommitting ? 'Committing...' : 'Commit'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Column: Diff Viewer */}
      <DiffViewer />
    </div>
  );
}

function FileRow({
  file,
  isSelected,
  onClick,
  onAction,
  onDiscard,
  actionType,
}: {
  file: FileChange;
  isSelected: boolean;
  onClick: () => void;
  onAction: () => void;
  onDiscard?: (e: React.MouseEvent) => void;
  actionType: 'stage' | 'unstage';
}) {
  const statusColor =
    file.status === 'added'
      ? 'text-emerald-600 dark:text-emerald-400 font-bold'
      : file.status === 'deleted'
      ? 'text-rose-600 dark:text-rose-400 font-bold'
      : file.status === 'untracked'
      ? 'text-gray-400'
      : 'text-amber-600 dark:text-amber-400 font-bold';

  const statusBadge =
    file.status === 'added'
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
      className={`group flex items-center justify-between px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
        isSelected
          ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-100 font-medium'
          : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
      }`}
    >
      <div className="flex items-center gap-2 truncate flex-1 min-w-0">
        <span className={`w-3.5 text-center font-mono text-[10px] ${statusColor}`}>
          {statusBadge}
        </span>
        <span className="truncate text-[11px]">{file.path}</span>
      </div>

      <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
        {onDiscard && (
          <button
            type="button"
            onClick={onDiscard}
            className="p-0.5 hover:text-rose-600 rounded"
            title="Discard changes"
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
          title={actionType === 'stage' ? 'Stage file' : 'Unstage file'}
        >
          {actionType === 'stage' ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
        </button>
      </div>
    </div>
  );
}
