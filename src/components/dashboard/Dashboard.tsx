import { useMemo } from 'react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { FilterToolbar } from './FilterToolbar';
import { ProjectCard } from './ProjectCard';
import { ProjectGroup } from './ProjectGroup';
import { BulkDock } from './BulkDock';
import { AddProjectModal } from './AddProjectModal';
import { FolderGit2, Plus, Search, RefreshCw } from 'lucide-react';

interface DashboardProps {
  isAddModalOpen: boolean;
  setIsAddModalOpen: (open: boolean) => void;
}

export function Dashboard({ isAddModalOpen, setIsAddModalOpen }: DashboardProps) {
  const {
    projects,
    loading,
    searchQuery,
    statusFilter,
    selectedLabels,
    favoritesOnly,
    showArchived,
    sortBy,
    layout,
    groupBy,
  } = useWorkspaceStore();

  // 1. Filter
  const filtered = useMemo(() => {
    return projects.filter((p) => {
      // Search match
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesPath = p.localPath.toLowerCase().includes(q);
        const matchesRemote = (p.remoteUrl || '').toLowerCase().includes(q);
        const matchesBranch = (p.gitStatus?.currentBranch || '').toLowerCase().includes(q);
        const matchesLabel = (p.labels || []).some((l) => l.toLowerCase().includes(q));
        if (!matchesName && !matchesPath && !matchesRemote && !matchesBranch && !matchesLabel) {
          return false;
        }
      }

      // Status match
      if (statusFilter !== 'all') {
        if (p.projectStatus !== statusFilter) return false;
      }

      // Favorites match
      if (favoritesOnly && !p.favorite) return false;

      // Archived match
      if (!showArchived && p.archived) return false;

      // Labels match (AND logic if multiple selected)
      if (selectedLabels.length > 0) {
        const hasAll = selectedLabels.every((sel) =>
          (p.labels || []).some((l) => l.toLowerCase() === sel.toLowerCase())
        );
        if (!hasAll) return false;
      }

      return true;
    });
  }, [projects, searchQuery, statusFilter, favoritesOnly, showArchived, selectedLabels]);

  // 2. Sort
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      if (sortBy === 'favorite') {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      } else if (sortBy === 'dirty') {
        const aDirty = (a.gitStatus?.uncommittedFiles ?? 0) + (a.gitStatus?.unpushedCommits ?? 0);
        const bDirty = (b.gitStatus?.uncommittedFiles ?? 0) + (b.gitStatus?.unpushedCommits ?? 0);
        if (aDirty !== bDirty) return bDirty - aDirty;
      }
      return a.name.localeCompare(b.name);
    });
  }, [filtered, sortBy]);

  // 3. Group
  const groupedSections = useMemo(() => {
    if (groupBy === 'none') return null;

    const map = new Map<string, typeof sorted>();

    if (groupBy === 'label') {
      for (const p of sorted) {
        if (!p.labels || p.labels.length === 0) {
          const list = map.get('No Label') || [];
          list.push(p);
          map.set('No Label', list);
        } else {
          for (const l of p.labels) {
            const list = map.get(l) || [];
            list.push(p);
            map.set(l, list);
          }
        }
      }
    } else if (groupBy === 'folder') {
      for (const p of sorted) {
        const parts = p.localPath.split('/').filter(Boolean);
        const parent = parts.length > 1 ? parts[parts.length - 2] : 'Root';
        const list = map.get(parent) || [];
        list.push(p);
        map.set(parent, list);
      }
    } else if (groupBy === 'host') {
      for (const p of sorted) {
        const key = p.remoteHost.toUpperCase();
        const list = map.get(key) || [];
        list.push(p);
        map.set(key, list);
      }
    }

    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [sorted, groupBy]);

  const containerClass =
    layout === 'grid'
      ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3'
      : 'flex flex-col gap-2.5';

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-gray-50 dark:bg-gray-950 overflow-y-auto">
      {/* Search and Filters Toolbar */}
      <FilterToolbar />

      {/* Main Board Content */}
      <main className="flex-1 p-4 pb-24">
        {loading && projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
            <RefreshCw className="w-6 h-6 animate-spin text-teal-600" />
            <p className="text-xs">Loading repositories...</p>
          </div>
        ) : projects.length === 0 ? (
          <div className="max-w-md mx-auto py-20 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 mx-auto flex items-center justify-center">
              <FolderGit2 className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">
                No Projects Added Yet
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                Scan your local directories, add an existing repo, or one-click import from BitGit.
              </p>
            </div>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Your First Project</span>
            </button>
          </div>
        ) : sorted.length === 0 ? (
          <div className="max-w-sm mx-auto py-20 text-center space-y-3">
            <Search className="w-8 h-8 text-gray-400 mx-auto" />
            <p className="text-xs text-gray-500">No repositories match your current filter criteria.</p>
          </div>
        ) : groupedSections ? (
          <div className="space-y-6">
            {groupedSections.map(([groupName, groupProjects]) => (
              <ProjectGroup
                key={groupName}
                title={groupName}
                projects={groupProjects}
                layout={layout}
              />
            ))}
          </div>
        ) : (
          <div className={containerClass}>
            {sorted.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </main>

      {/* Floating Bottom Bulk Action Dock */}
      <BulkDock />

      {/* Add / Import Modal */}
      <AddProjectModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />
    </div>
  );
}
