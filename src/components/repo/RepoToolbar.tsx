import { useRepoStore } from '../../stores/useRepoStore';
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
  Archive,
  Tag,
  Terminal,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';

interface RepoToolbarProps {
  project: Project;
}

export function RepoToolbar({ project }: RepoToolbarProps) {
  const {
    files,
    doFetch,
    executingCmd,
    loadRepoData,
    setActiveModal,
    setViewMode,
    viewMode,
  } = useRepoStore();

  const ahead = project.gitStatus?.unpushedCommits ?? 0;
  const behind = project.gitStatus?.behindCommits ?? 0;
  const dirtyCount = files.length;

  const handleOpenTerminal = () => {
    tauriApi.openInTerminal(project.localPath).catch((err) => {
      toast.error(`Could not open terminal: ${err}`);
    });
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
          title="Commit History & Graph"
        >
          <History className="w-4 h-4 mb-0.5" />
          <span>History</span>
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
          title="File Status & Commit Area"
        >
          <div className="relative">
            <GitCommit className="w-4 h-4 mb-0.5" />
            {dirtyCount > 0 && (
              <span className="absolute -top-1 -right-2.5 px-1 text-[9px] font-mono bg-amber-500 text-white rounded-full font-bold leading-tight">
                {dirtyCount}
              </span>
            )}
          </div>
          <span>Commit</span>
        </button>

        <div className="h-5 w-px bg-gray-200 dark:bg-gray-800 mx-1" />

        {/* Pull Button */}
        <button
          type="button"
          onClick={() => setActiveModal('pull')}
          disabled={executingCmd}
          className="relative flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title="Pull from remote"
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
          <span>Pull</span>
        </button>

        {/* Push Button */}
        <button
          type="button"
          onClick={() => setActiveModal('push')}
          disabled={executingCmd}
          className="relative flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title="Push to remote"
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
          <span>Push</span>
        </button>

        {/* Fetch Button */}
        <button
          type="button"
          onClick={() => void doFetch()}
          disabled={executingCmd}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title="Fetch from all remotes"
        >
          <RefreshCw className={`w-4 h-4 mb-0.5 ${executingCmd ? 'animate-spin text-teal-600' : ''}`} />
          <span>Fetch</span>
        </button>

        <div className="h-5 w-px bg-gray-200 dark:bg-gray-800 mx-1" />

        {/* Branch */}
        <button
          type="button"
          onClick={() => setActiveModal('branch')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title="Create or switch branch"
        >
          <GitBranch className="w-4 h-4 mb-0.5" />
          <span>Branch</span>
        </button>

        {/* Tag */}
        <button
          type="button"
          onClick={() => setActiveModal('tag')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title="Create or manage tags"
        >
          <Tag className="w-4 h-4 mb-0.5" />
          <span>Tag</span>
        </button>

        {/* Stash */}
        <button
          type="button"
          onClick={() => setActiveModal('stash')}
          className="flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/50 dark:hover:bg-gray-800/50 transition-colors"
          title="Stash changes"
        >
          <Archive className="w-4 h-4 mb-0.5" />
          <span>Stash</span>
        </button>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-1 text-gray-500">
        <button
          type="button"
          onClick={handleOpenTerminal}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-gray-200/60 dark:hover:bg-gray-800 text-xs font-medium text-gray-700 dark:text-gray-300 transition-colors"
          title="Open Repository in Terminal"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>Terminal</span>
        </button>

        <button
          type="button"
          onClick={() => void loadRepoData()}
          className="p-1.5 rounded-md hover:bg-gray-200/60 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 transition-colors"
          title="Reload Repository Status"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
