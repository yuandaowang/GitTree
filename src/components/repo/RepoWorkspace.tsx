import { lazy, Suspense, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { Project } from '../../types';
import { useRepoStore } from '../../stores/useRepoStore';
import { RepoToolbar } from './RepoToolbar';
import { RepoSidebar } from './RepoSidebar';
import { FileStatusView } from './FileStatusView';
import { CommitGraphView } from './CommitGraphView';
import { BisectWizardBar } from './BisectWizardBar';
import { SplitResizer, usePersistentSplit } from './SplitResizer';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { Terminal, CheckCircle2, AlertCircle, X, ChevronUp, ChevronDown, ShieldAlert } from 'lucide-react';

const InsightsView = lazy(() =>
  import('./InsightsView').then((m) => ({ default: m.InsightsView }))
);
const PullModal = lazy(() =>
  import('./dialogs/PullModal').then((m) => ({ default: m.PullModal }))
);
const PushModal = lazy(() =>
  import('./dialogs/PushModal').then((m) => ({ default: m.PushModal }))
);
const RemoteModal = lazy(() =>
  import('./dialogs/RemoteModal').then((m) => ({ default: m.RemoteModal }))
);
const BranchModal = lazy(() =>
  import('./dialogs/BranchModal').then((m) => ({ default: m.BranchModal }))
);
const TagModal = lazy(() =>
  import('./dialogs/TagModal').then((m) => ({ default: m.TagModal }))
);
const StashModal = lazy(() =>
  import('./dialogs/StashModal').then((m) => ({ default: m.StashModal }))
);
const WorktreeModal = lazy(() =>
  import('./dialogs/WorktreeModal').then((m) => ({ default: m.WorktreeModal }))
);
const ReflogModal = lazy(() =>
  import('./dialogs/ReflogModal').then((m) => ({ default: m.ReflogModal }))
);
const CompareModal = lazy(() =>
  import('./dialogs/CompareModal').then((m) => ({ default: m.CompareModal }))
);
const RemoteResetModal = lazy(() =>
  import('./dialogs/RemoteResetModal').then((m) => ({ default: m.RemoteResetModal }))
);
const InteractiveRebaseModal = lazy(() =>
  import('./dialogs/InteractiveRebaseModal').then((m) => ({ default: m.InteractiveRebaseModal }))
);
const BisectModal = lazy(() =>
  import('./dialogs/BisectModal').then((m) => ({ default: m.BisectModal }))
);

const REPO_MODALS = {
  remoteReset: RemoteResetModal,
  pull: PullModal,
  push: PushModal,
  remote: RemoteModal,
  branch: BranchModal,
  tag: TagModal,
  stash: StashModal,
  worktree: WorktreeModal,
  reflog: ReflogModal,
  compare: CompareModal,
  interactiveRebase: InteractiveRebaseModal,
  bisect: BisectModal,
} as const;

interface RepoWorkspaceProps {
  project: Project;
  repoPath?: string;
}

export function RepoWorkspace({ project, repoPath }: RepoWorkspaceProps) {
  const effectiveRepoPath = repoPath || project.localPath;
  const { t } = useTranslation('repo');
  const { currentRepoPath, setRepoPath, viewMode, activeModal, lastCmdResult, clearCmdResult } =
    useRepoStore(
      useShallow((s) => ({
        currentRepoPath: s.currentRepoPath,
        setRepoPath: s.setRepoPath,
        viewMode: s.viewMode,
        activeModal: s.activeModal,
        lastCmdResult: s.lastCmdResult,
        clearCmdResult: s.clearCmdResult,
      }))
    );
  const ActiveDialog = activeModal ? REPO_MODALS[activeModal] : null;
  const setProjectTrust = useWorkspaceStore((s) => s.setProjectTrust);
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
      <RepoToolbar project={project} repoPath={effectiveRepoPath} />
      {!project.trusted && (
        <div className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <p className="min-w-0 flex-1">{t('trust.banner')}</p>
          <button
            type="button"
            onClick={() => void setProjectTrust(project.id, true)}
            className="shrink-0 rounded-md bg-amber-700 px-2.5 py-1 font-semibold text-white hover:bg-amber-800"
          >
            {t('trust.trustAction')}
          </button>
        </div>
      )}

      {/* Active Git Bisect Wizard Bar */}
      <BisectWizardBar />

      {/* Main Body: Sidebar + Active View */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        <RepoSidebar width={sidebarWidth} trusted={project.trusted} />

        <SplitResizer
          orientation="vertical"
          onDragDelta={(delta) => setSidebarWidth((w) => w + delta)}
          onReset={resetSidebarWidth}
        />

        {viewMode === 'status' ? (
          <FileStatusView />
        ) : viewMode === 'insights' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-white dark:bg-gray-900" />
            }
          >
            <InsightsView />
          </Suspense>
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
      {ActiveDialog && (
        <Suspense fallback={null}>
          <ActiveDialog />
        </Suspense>
      )}
    </div>
  );
}
