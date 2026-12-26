import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useTransferStore } from '../../stores/useTransferStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import type { Project } from '../../types';
import { tauriApi } from '../../lib/tauri';
import toast from 'react-hot-toast';
import {
  GitCommit,
  History,
  Download,
  Upload,
  RefreshCw,
  GitBranch,
  GitFork,
  Archive,
  Tag,
  Terminal,
  Code2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Undo2,
  ChevronDown,
  BarChart3,
  GitCompare,
  SearchCode,
} from 'lucide-react';

interface RepoToolbarProps {
  project: Project;
  repoPath?: string;
}

export function RepoToolbar({ project, repoPath }: RepoToolbarProps) {
  const effectiveRepoPath = repoPath || project.localPath;
  const transfer = useTransferStore(s => s.tasks.find(task => task.path === effectiveRepoPath && !task.finished));
  const { t } = useTranslation(['repo', 'dashboard']);
  const {
    files,
    branches,
    remotes,
    quickUndoCandidate,
    doFetch,
    executingCmd: executingLocal,
    loadRepoData,
    setActiveModal,
    setViewMode,
    viewMode,
    createBranch,
    resetToCommit,
  } = useRepoStore(
    useShallow((s) => ({
      files: s.files,
      branches: s.branches,
      remotes: s.remotes,
      quickUndoCandidate: s.quickUndoCandidate,
      doFetch: s.doFetch,
      executingCmd: s.executingCmd,
      loadRepoData: s.loadRepoData,
      setActiveModal: s.setActiveModal,
      setViewMode: s.setViewMode,
      viewMode: s.viewMode,
      createBranch: s.createBranch,
      resetToCommit: s.resetToCommit,
    }))
  );

  const executingCmd = executingLocal || Boolean(transfer);
  const [undoMenuOpen, setUndoMenuOpen] = useState(false);
  const undoMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!undoMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (undoMenuRef.current && !undoMenuRef.current.contains(e.target as Node)) {
        setUndoMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUndoMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [undoMenuOpen]);

  const repoTrusted = project.trusted;
  const ahead = project.gitStatus?.unpushedCommits ?? 0;
  const behind = project.gitStatus?.behindCommits ?? 0;
  const dirtyCount = files.length;

  const handleOpenTerminal = () => {
    tauriApi.openInTerminal(effectiveRepoPath).catch((err) => {
      toast.error(t('dashboard:toast.terminalFailed', { error: String(err) }));
    });
  };

  const handleOpenEditor = () => {
    tauriApi.openInEditor(effectiveRepoPath).catch((err) => {
      toast.error(t('dashboard:toast.editorFailed', { error: String(err) }));
    });
  };

  const handleQuickUndoReset = async () => {
    setUndoMenuOpen(false);
    if (!quickUndoCandidate) return;
    const ok = await confirmDialog({
      title: t('repo:toolbar.undoResetConfirmTitle'),
      message: t('repo:toolbar.undoResetConfirmMsg', {
        sha: quickUndoCandidate.previous.shortId,
        selector: quickUndoCandidate.previous.selector,
      }),
      danger: true,
    });
    if (!ok) return;
    await resetToCommit(quickUndoCandidate.previous.commitId, 'mixed');
  };

  const handleQuickUndoRescue = async () => {
    setUndoMenuOpen(false);
    if (!quickUndoCandidate) return;
    const baseName = `rescue/${quickUndoCandidate.previous.shortId}`;
    const existingNames = new Set(branches.filter((b) => !b.isRemote).map((b) => b.name));
    let targetBranch = baseName;
    if (existingNames.has(targetBranch)) {
      let idx = 2;
      while (existingNames.has(`${baseName}-${idx}`)) {
        idx += 1;
      }
      targetBranch = `${baseName}-${idx}`;
    }

    const ok = await confirmDialog({
      title: t('repo:toolbar.undoConfirmTitle'),
      message: t('repo:toolbar.undoConfirmMsg', {
        action: quickUndoCandidate.latest.action,
        sha: quickUndoCandidate.previous.shortId,
        selector: quickUndoCandidate.previous.selector,
        branch: targetBranch,
      }),
    });
    if (!ok) return;
    await createBranch(targetBranch, true, quickUndoCandidate.previous.commitId);
  };

  return (
    <div className="h-12 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950 px-4 flex items-center justify-between select-none">
      <div className="flex items-center gap-1">
        {/* History / Graph Button */}
        <button
          type="button"
          onClick={() => setViewMode('history')}
          className={`flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium transition-colors ${
            viewMode === 'history'
              ? 'bg-white dark:bg-gray-800 text-teal-600 dark:text-teal-400 shadow-xs'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
          title={t('repo:toolbar.historyTooltip')}
        >
          <History className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.history')}</span>
        </button>

        {/* Commit / File Status Button */}
        <button
          type="button"
          onClick={() => setViewMode('status')}
          className={`relative flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium transition-colors ${
            viewMode === 'status'
              ? 'bg-white dark:bg-gray-800 text-teal-600 dark:text-teal-400 shadow-xs'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
          title={t('repo:toolbar.commitTooltip')}
        >
          <div className="relative">
            <GitCommit className="w-4 h-4 mb-0.5" />
            {dirtyCount > 0 && (
              <span className="absolute -top-1 -right-2.5 px-1 text-[9px] font-mono bg-amber-500 text-white rounded-full font-bold leading-tight">
                {dirtyCount}
              </span>
            )}
          </div>
          <span>{t('repo:toolbar.commit')}</span>
        </button>

        {/* Insights / Charts Button */}
        <button
          type="button"
          onClick={() => setViewMode('insights')}
          className={`flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium transition-colors ${
            viewMode === 'insights'
              ? 'bg-white dark:bg-gray-800 text-teal-600 dark:text-teal-400 shadow-xs'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
          title={t('repo:toolbar.insightsTooltip')}
        >
          <BarChart3 className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.insights')}</span>
        </button>

        <div className="h-5 w-px bg-gray-200 dark:bg-gray-800 mx-1" />

        {/* Pull Button */}
        <button
          type="button"
          onClick={() => setActiveModal('pull')}
          disabled={executingCmd || !repoTrusted}
          className="relative flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors disabled:opacity-40"
          title={repoTrusted ? t('repo:toolbar.pullTooltip') : t('repo:trust.blocked')}
        >
          <div className="relative">
            <Download className="w-4 h-4 mb-0.5" />
            {behind > 0 && (
              <span className="absolute -top-1 -right-2 px-1 text-[9px] font-mono bg-blue-600 text-white rounded-full flex items-center font-bold">
                <ArrowDown className="w-2 h-2" />
                {behind}
              </span>
            )}
          </div>
          <span>{t('repo:toolbar.pull')}</span>
        </button>

        {/* Push Button */}
        <button
          type="button"
          onClick={() => setActiveModal('push')}
          disabled={executingCmd || !repoTrusted}
          className="relative flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors disabled:opacity-40"
          title={repoTrusted ? t('repo:toolbar.pushTooltip') : t('repo:trust.blocked')}
        >
          <div className="relative">
            <Upload className="w-4 h-4 mb-0.5" />
            {ahead > 0 && (
              <span className="absolute -top-1 -right-2 px-1 text-[9px] font-mono bg-teal-600 text-white rounded-full flex items-center font-bold">
                <ArrowUp className="w-2 h-2" />
                {ahead}
              </span>
            )}
          </div>
          <span>{t('repo:toolbar.push')}</span>
        </button>

        {/* Fetch Button */}
        <button
          type="button"
          onClick={() => void doFetch()}
          disabled={executingCmd || !repoTrusted || !remotes.length}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors disabled:opacity-40"
          title={!repoTrusted ? t('repo:trust.blocked') : !remotes.length ? t('dashboard:toast.noRemote')
            : remotes.length === 1 ? t('repo:sidebar.fetchRemote', { name: remotes[0].name }) : t('repo:toolbar.fetchTooltip')}
        >
          <RefreshCw className={`w-4 h-4 mb-0.5 ${transfer?.operation === 'fetch_interactive' ? 'animate-spin text-teal-600' : ''}`} />
          <span>{t(remotes.length > 1 ? 'repo:toolbar.fetchAll' : 'repo:toolbar.fetch')}</span>
        </button>

        <div className="h-5 w-px bg-gray-200 dark:bg-gray-800 mx-1" />

        {/* Branch */}
        <button
          type="button"
          onClick={() => setActiveModal('branch')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.branchTooltip')}
        >
          <GitBranch className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.branch')}</span>
        </button>

        {/* Tag */}
        <button
          type="button"
          onClick={() => setActiveModal('tag')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.tagTooltip')}
        >
          <Tag className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.tag')}</span>
        </button>

        {/* Stash */}
        <button
          type="button"
          onClick={() => setActiveModal('stash')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.stashTooltip')}
        >
          <Archive className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.stash')}</span>
        </button>

        {/* Worktree */}
        <button
          type="button"
          onClick={() => setActiveModal('worktree')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.worktreeTooltip')}
        >
          <GitFork className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.worktree')}</span>
        </button>

        {/* Reflog Time Machine */}
        <button
          type="button"
          onClick={() => setActiveModal('reflog')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.reflogTooltip')}
        >
          <RotateCcw className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.reflog')}</span>
        </button>

        {/* Quick Undo Last Dangerous Action */}
        <div className="relative" ref={undoMenuRef}>
          <button
            type="button"
            onClick={() => {
              if (!quickUndoCandidate) {
                setActiveModal('reflog');
              } else {
                setUndoMenuOpen((prev) => !prev);
              }
            }}
            className={`flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium transition-colors ${
              quickUndoCandidate
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/25'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
            }`}
            title={
              quickUndoCandidate
                ? t('repo:toolbar.undoActiveTooltip', {
                    action: quickUndoCandidate.latest.action,
                    sha: quickUndoCandidate.previous.shortId,
                    selector: quickUndoCandidate.previous.selector,
                  })
                : t('repo:toolbar.undoIdleTooltip')
            }
          >
            <div className="flex items-center gap-0.5 mb-0.5">
              <Undo2 className="w-4 h-4" />
              {quickUndoCandidate && <ChevronDown className="w-3 h-3 opacity-75" />}
            </div>
            <span>{t('repo:toolbar.undo')}</span>
          </button>

          {undoMenuOpen && quickUndoCandidate && (
            <div className="absolute left-0 top-full mt-1 w-72 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl py-1.5 z-50 text-left">
              <button
                type="button"
                onClick={() => void handleQuickUndoReset()}
                className="w-full px-3 py-2 text-left hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {t('repo:toolbar.undoMenuResetBranch', {
                    sha: quickUndoCandidate.previous.shortId,
                  })}
                </div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                  {t('repo:toolbar.undoMenuResetBranchDesc', {
                    selector: quickUndoCandidate.previous.selector,
                  })}
                </div>
              </button>
              <button
                type="button"
                onClick={() => void handleQuickUndoRescue()}
                className="w-full px-3 py-2 text-left hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors border-t border-gray-100 dark:border-gray-800"
              >
                <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {t('repo:toolbar.undoMenuRescueBranch', {
                    sha: quickUndoCandidate.previous.shortId,
                  })}
                </div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                  {t('repo:toolbar.undoMenuRescueBranchDesc')}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUndoMenuOpen(false);
                  setActiveModal('reflog');
                }}
                className="w-full px-3 py-1.5 text-left text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 border-t border-gray-100 dark:border-gray-800"
              >
                {t('repo:toolbar.undoMenuOpenReflog')}
              </button>
            </div>
          )}
        </div>

        {/* Compare & Changelog */}
        <button
          type="button"
          onClick={() => setActiveModal('compare')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.compareTooltip')}
        >
          <GitCompare className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.compare')}</span>
        </button>

        {/* Git Bisect Wizard */}
        <button
          type="button"
          onClick={() => setActiveModal('bisect')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title={t('repo:toolbar.bisectTooltip')}
        >
          <SearchCode className="w-4 h-4 mb-0.5" />
          <span>{t('repo:toolbar.bisect')}</span>
        </button>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-1 text-gray-500">
        <button
          type="button"
          onClick={handleOpenEditor}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-gray-200/60 dark:hover:bg-gray-800 text-xs font-medium text-gray-700 dark:text-gray-300 transition-colors"
          title={t('repo:toolbar.editorTooltip')}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>{t('repo:toolbar.editor')}</span>
        </button>

        <button
          type="button"
          onClick={handleOpenTerminal}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-gray-200/60 dark:hover:bg-gray-800 text-xs font-medium text-gray-700 dark:text-gray-300 transition-colors"
          title={t('repo:toolbar.terminalTooltip')}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>{t('repo:toolbar.terminal')}</span>
        </button>

        <button
          type="button"
          onClick={() => void loadRepoData()}
          className="p-1.5 rounded-md hover:bg-gray-200/60 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 transition-colors"
          title={t('repo:toolbar.reloadTooltip')}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
