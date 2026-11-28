import { useEffect } from 'react';
import type { Project } from '../../types';
import { useRepoStore } from '../../stores/useRepoStore';
import { RepoToolbar } from './RepoToolbar';
import { RepoSidebar } from './RepoSidebar';
import { FileStatusView } from './FileStatusView';
import { PullModal } from './dialogs/PullModal';
import { PushModal } from './dialogs/PushModal';

interface RepoWorkspaceProps {
  project: Project;
}

export function RepoWorkspace({ project }: RepoWorkspaceProps) {
  const { currentRepoPath, setRepoPath, viewMode, commits } = useRepoStore();

  useEffect(() => {
    if (currentRepoPath !== project.localPath) {
      setRepoPath(project.localPath);
    }
  }, [project.localPath, currentRepoPath, setRepoPath]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-900 select-none">
      {/* Top SourceTree-style Toolbar */}
      <RepoToolbar project={project} />

      {/* Main Body: Sidebar + Active View */}
      <div className="flex-1 flex overflow-hidden">
        <RepoSidebar />

        {viewMode === 'status' ? (
          <FileStatusView />
        ) : (
          /* History placeholder (ready for Phase 4 Commit Graph) */
          <div className="flex-1 flex flex-col p-4 overflow-y-auto">
            <div className="text-xs font-bold text-gray-500 mb-2">
              Recent Commits ({commits.length})
            </div>
            <div className="space-y-1">
              {commits.map((c) => (
                <div
                  key={c.id}
                  className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 text-xs flex items-center justify-between"
                >
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-teal-600 font-bold">{c.shortId}</span>
                    <span className="font-medium truncate">{c.summary}</span>
                  </div>
                  <span className="text-gray-400 text-[10px] shrink-0 font-mono">
                    {c.authorName} · {new Date(c.timestamp * 1000).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Dialogs */}
      <PullModal />
      <PushModal />
    </div>
  );
}
