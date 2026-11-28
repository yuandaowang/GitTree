import { useRepoStore } from '../../stores/useRepoStore';
import {
  FileText,
  History,
  GitBranch,
  Tag,
  Archive,
  ChevronDown,
  ChevronRight,
  FolderGit2,
} from 'lucide-react';
import { useState } from 'react';

export function RepoSidebar() {
  const {
    files,
    branches,
    tags,
    stashes,
    viewMode,
    setViewMode,
  } = useRepoStore();

  const [branchesExpanded, setBranchesExpanded] = useState(true);
  const [remotesExpanded, setRemotesExpanded] = useState(true);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [stashesExpanded, setStashesExpanded] = useState(false);

  const localBranches = branches.filter((b) => !b.isRemote);
  const remoteBranches = branches.filter((b) => b.isRemote);

  const unstagedCount = files.filter((f) => !f.isStaged).length;
  const stagedCount = files.filter((f) => f.isStaged).length;
  const totalChanges = unstagedCount + stagedCount;

  return (
    <aside className="w-56 border-r border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-950/80 flex flex-col select-none overflow-y-auto text-xs py-2">
      {/* Workspace Section */}
      <div className="px-3 pb-2 space-y-0.5">
        <div className="px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
          Workspace
        </div>

        <button
          type="button"
          onClick={() => setViewMode('status')}
          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg font-medium transition-colors ${
            viewMode === 'status'
              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <FileText className="w-3.5 h-3.5 text-teal-600" />
            <span>File Status</span>
          </div>
          {totalChanges > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold">
              {totalChanges}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setViewMode('history')}
          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg font-medium transition-colors ${
            viewMode === 'history'
              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <History className="w-3.5 h-3.5 text-teal-600" />
            <span>History / Graph</span>
          </div>
        </button>
      </div>

      <div className="h-px bg-gray-200 dark:border-gray-800 my-1 mx-3" />

      {/* Branches Section */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setBranchesExpanded(!branchesExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>Branches ({localBranches.length})</span>
          {branchesExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>

        {branchesExpanded && (
          <div className="space-y-0.5 pl-1">
            {localBranches.map((b) => (
              <div
                key={b.name}
                className={`flex items-center justify-between px-2 py-1 rounded-md text-[11px] truncate cursor-pointer ${
                  b.isCurrent
                    ? 'bg-teal-100/60 dark:bg-teal-900/40 text-teal-800 dark:text-teal-200 font-bold'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
                }`}
                title={b.name}
              >
                <div className="flex items-center gap-1.5 truncate">
                  <GitBranch className="w-3 h-3 shrink-0 text-teal-600" />
                  <span className="truncate">{b.name}</span>
                </div>
                {b.isCurrent && (
                  <span className="text-[9px] bg-teal-600 text-white px-1 rounded">HEAD</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Remotes Section */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setRemotesExpanded(!remotesExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>Remotes ({remoteBranches.length})</span>
          {remotesExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>

        {remotesExpanded && (
          <div className="space-y-0.5 pl-1">
            {remoteBranches.map((b) => (
              <div
                key={b.name}
                className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-gray-600 dark:text-gray-400 hover:bg-gray-200/50 dark:hover:bg-gray-800/50 truncate cursor-pointer"
                title={b.name}
              >
                <FolderGit2 className="w-3 h-3 shrink-0 text-gray-400" />
                <span className="truncate">{b.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tags Section */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setTagsExpanded(!tagsExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>Tags ({tags.length})</span>
          {tagsExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>

        {tagsExpanded && (
          <div className="space-y-0.5 pl-1">
            {tags.length === 0 ? (
              <span className="px-2 py-1 text-[10px] text-gray-400 block">No tags</span>
            ) : (
              tags.map((t) => (
                <div
                  key={t.name}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50 truncate cursor-pointer"
                  title={t.name}
                >
                  <Tag className="w-3 h-3 shrink-0 text-amber-500" />
                  <span className="truncate">{t.name}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Stashes Section */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setStashesExpanded(!stashesExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>Stashes ({stashes.length})</span>
          {stashesExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>

        {stashesExpanded && (
          <div className="space-y-0.5 pl-1">
            {stashes.length === 0 ? (
              <span className="px-2 py-1 text-[10px] text-gray-400 block">No stashes</span>
            ) : (
              stashes.map((s) => (
                <div
                  key={s.index}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50 truncate cursor-pointer"
                  title={s.message}
                >
                  <Archive className="w-3 h-3 shrink-0 text-blue-500" />
                  <span className="truncate font-mono">stash@{`{${s.index}}`}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
