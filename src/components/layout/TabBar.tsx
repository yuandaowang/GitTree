import React from 'react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import {
  FolderGit2,
  X,
  Plus,
  RefreshCw,
  Sun,
  Moon,
  GitBranch,
  Settings,
} from 'lucide-react';

interface TabBarProps {
  onAddProject: () => void;
  onOpenSettings: () => void;
}

export function TabBar({ onAddProject, onOpenSettings }: TabBarProps) {
  const {
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    projects,
    refreshAllProjects,
    isRefreshingAll,
    isDark,
    toggleTheme,
  } = useWorkspaceStore();

  const handleAuxClick = (e: React.MouseEvent, tabId: string) => {
    if (e.button === 1 && tabId !== 'home') {
      e.preventDefault();
      closeTab(tabId);
    }
  };

  return (
    <header className="h-11 border-b border-gray-200 dark:border-gray-800 bg-gray-100/80 dark:bg-gray-950 flex items-center justify-between px-2 select-none z-20">
      {/* Left Tabs Area */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-[70%] h-full pt-1.5">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const project = tab.projectId
            ? projects.find((p) => p.id === tab.projectId)
            : null;

          const hasDirty = (project?.gitStatus?.uncommittedFiles ?? 0) > 0;
          const hasAhead = (project?.gitStatus?.unpushedCommits ?? 0) > 0;

          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              onAuxClick={(e) => handleAuxClick(e, tab.id)}
              className={`group flex items-center gap-2 px-3 py-1.5 rounded-t-lg text-xs font-medium cursor-pointer transition-colors border-t border-x ${
                isActive
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-200 dark:border-gray-800 shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 border-transparent hover:bg-gray-200/60 dark:hover:bg-gray-900/40'
              }`}
              title={
                tab.type === 'home'
                  ? 'Dashboard (Projects Overview)'
                  : `${tab.title} (${tab.repoPath})`
              }
            >
              {tab.type === 'home' ? (
                <>
                  <FolderGit2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Projects</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-mono">
                    {projects.length}
                  </span>
                </>
              ) : (
                <>
                  <GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span className="max-w-[120px] truncate">{tab.title}</span>
                  {project?.projectStatus === 'error' ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" title="Repo state error" />
                  ) : hasDirty || hasAhead ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-amber-500"
                      title="Has pending changes or unpushed commits"
                    />
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/70" title="Clean" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    className="p-0.5 rounded-md hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 opacity-60 group-hover:opacity-100 transition-opacity"
                    title="Close tab (⌘W / Middle click)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Right Quick Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleTheme}
          className="p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors"
          title={`Theme: ${isDark ? 'Dark' : 'Light'} (⌘D)`}
        >
          {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => void refreshAllProjects()}
          disabled={isRefreshingAll}
          className="p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
          title="Refresh all repositories (⌘R)"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshingAll ? 'animate-spin text-teal-600' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onAddProject}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-600 dark:bg-teal-700 hover:bg-teal-700 dark:hover:bg-teal-800 rounded-md shadow-xs transition-colors"
          title="Add, scan, clone, or import repositories (⌘N)"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Project</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors"
          title="Settings (⌘,)"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
