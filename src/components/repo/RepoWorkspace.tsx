import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { Project } from '../../types';
import { useRepoStore } from '../../stores/useRepoStore';
import { RepoToolbar } from './RepoToolbar';
import { RepoSidebar } from './RepoSidebar';
import { FileStatusView } from './FileStatusView';
import { CommitGraphView } from './CommitGraphView';
import { InsightsView } from './InsightsView';
import { BisectWizardBar } from './BisectWizardBar';
import { SplitResizer, usePersistentSplit } from './SplitResizer';
import { PullModal } from './dialogs/PullModal';
import { PushModal } from './dialogs/PushModal';
import { RemoteModal } from './dialogs/RemoteModal';
import { BranchModal } from './dialogs/BranchModal';
import { TagModal } from './dialogs/TagModal';
import { StashModal } from './dialogs/StashModal';
import { WorktreeModal } from './dialogs/WorktreeModal';
import { ReflogModal } from './dialogs/ReflogModal';
import { CompareModal } from './dialogs/CompareModal';
import { InteractiveRebaseModal } from './dialogs/InteractiveRebaseModal';
import { BisectModal } from './dialogs/BisectModal';
import { Terminal, CheckCircle2, AlertCircle, X, ChevronUp, ChevronDown } from 'lucide-react';

interface RepoWorkspaceProps {
  project: Project;
  repoPath?: string;
}

export function RepoWorkspace({ project, repoPath }: RepoWorkspaceProps) {
  const effectiveRepoPath = repoPath || project.localPath;
  const { t } = useTranslation('repo');
  const { currentRepoPath, setRepoPath, viewMode, lastCmdResult, clearCmdResult } = useRepoStore(
    useShallow((s) => ({
      currentRepoPath: s.currentRepoPath,
      setRepoPath: s.setRepoPath,
      viewMode: s.viewMode,
      lastCmdResult: s.lastCmdResult,
      clearCmdResult: s.clearCmdResult,
    }))
  );
  const [logExpanded, setLogExpanded] = useState(false);
  const {
    size: sidebarWidth,
    setSize: setSidebarWidth,
    reset: resetSidebarWidth,
  } = usePersistentSplit({
    storageKey: 'gittree.split.repoSidebarWidth',
    defaultSize: 240,
    minSize: 170,
    maxSize: 420,
  });

  useLayoutEffect(() => {
    if (currentRepoPath !== effectiveRepoPath) {
      setRepoPath(effectiveRepoPath);
    }
  }, [effectiveRepoPath, currentRepoPath, setRepoPath]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-900 select-none">
      {/* Top SourceTree-style Toolbar */}
      <RepoToolbar project={project} repoPath={effectiveRepoPath} />

      {/* Active Git Bisect Wizard Bar */}
      <BisectWizardBar />

      {/* Main Body: Sidebar + Active View */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        <RepoSidebar width={sidebarWidth} />

        <SplitResizer
          orientation="vertical"
          onDragDelta={(delta) => setSidebarWidth((w) => w + delta)}
          onReset={resetSidebarWidth}
        />

        {viewMode === 'status' ? (
          <FileStatusView />
        ) : viewMode === 'insights' ? (
          <InsightsView />
        ) : (
          <CommitGraphView />
        )}
      </div>

      {/* Collapsible Execution Log Drawer */}
      {lastCmdResult && (
        <div className="border-t border-gray-200 dark:border-gray-800 bg-gray-950 text-gray-200 text-xs shrink-0">
          <div
            onClick={() => setLogExpanded(!logExpanded)}
            className="h-7 px-3 flex items-center justify-between cursor-pointer hover:bg-gray-900"
          >
            <div className="flex items-center gap-2 font-mono text-[11px] truncate">
              <Terminal className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              {lastCmdResult.success ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              )}
              <span className="font-semibold text-white">{lastCmdResult.commandLabel}</span>
              <span className="text-gray-400">({lastCmdResult.timestamp})</span>
              <span className="text-gray-400 truncate">
                {lastCmdResult.stderr || lastCmdResult.stdout || t('log.completed')}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLogExpanded(!logExpanded);
                }}
                className="p-0.5 text-gray-400 hover:text-white"
              >
                {logExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  clearCmdResult();
                }}
                className="p-0.5 text-gray-400 hover:text-white"
                title={t('log.dismissTooltip')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {logExpanded && (
            <pre className="max-h-36 overflow-auto px-3 py-2 bg-black/50 border-t border-gray-800 font-mono text-[11px] whitespace-pre-wrap text-gray-300">
              {`${t('log.exitCode', { code: lastCmdResult.code })}\n`}
              {lastCmdResult.stdout ? `STDOUT:\n${lastCmdResult.stdout}\n` : ''}
              {lastCmdResult.stderr ? `STDERR:\n${lastCmdResult.stderr}` : ''}
            </pre>
          )}
        </div>
      )}

      {/* Dialogs */}
      <PullModal />
      <PushModal />
      <RemoteModal />
      <BranchModal />
      <TagModal />
      <StashModal />
      <WorktreeModal />
      <ReflogModal />
      <CompareModal />
      <InteractiveRebaseModal />
      <BisectModal />
    </div>
  );
}
