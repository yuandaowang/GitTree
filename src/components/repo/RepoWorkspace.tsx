import { useEffect } from 'react';
import type { Project } from '../../types';
import { useRepoStore } from '../../stores/useRepoStore';
import { RepoToolbar } from './RepoToolbar';
import { RepoSidebar } from './RepoSidebar';
import { FileStatusView } from './FileStatusView';
import { CommitGraphView } from './CommitGraphView';
import { PullModal } from './dialogs/PullModal';
import { PushModal } from './dialogs/PushModal';
import { BranchModal } from './dialogs/BranchModal';
import { TagModal } from './dialogs/TagModal';
import { StashModal } from './dialogs/StashModal';

interface RepoWorkspaceProps {
  project: Project;
}

export function RepoWorkspace({ project }: RepoWorkspaceProps) {
  const { currentRepoPath, setRepoPath, viewMode } = useRepoStore();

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
          <CommitGraphView />
        )}
      </div>

      {/* Dialogs */}
      <PullModal />
      <PushModal />
      <BranchModal />
      <TagModal />
      <StashModal />
    </div>
  );
}
