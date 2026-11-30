import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { sortProjects } from '../../lib/dashboardView';
import { formatDateTime } from '../../lib/format';
import { FilterToolbar } from './FilterToolbar';
import { ProjectCard } from './ProjectCard';
import { ProjectGroup } from './ProjectGroup';
import { BulkDock } from './BulkDock';
import { AddProjectModal } from './AddProjectModal';
import {
  FolderGit2,
  Plus,
  Search,
  RefreshCw,
  Clock,
  GitBranch,
  ArrowUpRight,
  Move,
} from 'lucide-react';
import type { Project } from '../../types';

interface DashboardProps {
  isAddModalOpen: boolean;
  setIsAddModalOpen: (open: boolean) => void;
}

export function Dashboard({ isAddModalOpen, setIsAddModalOpen }: DashboardProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const {
    projects,
    loading,
    dashboardView,
    openRepoTab,
    searchQuery,
    statusFilter,
    selectedLabels,
    favoritesOnly,
    showArchived,
    sortBy,
    layout,
    density,
    groupBy,
    draggingProjectId,
    dragOverProjectId,
    dragCursor,
  } = useWorkspaceStore();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateWidth = () => setContainerWidth(el.clientWidth);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 1. Filter
  const filtered = useMemo(() => {
    return projects.filter((p) => {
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

      if (statusFilter !== 'all') {
        if (statusFilter === 'dirty') {
          const hasDirty =
            p.projectStatus === 'dirty' ||
            p.projectStatus === 'needs_sync' ||
            (p.gitStatus?.uncommittedFiles ?? 0) > 0;
          if (!hasDirty) return false;
        } else if (statusFilter === 'local_only') {
          const isLocal = p.projectStatus === 'local_only' || !p.gitStatus?.hasRemote;
          if (!isLocal) return false;
        } else if (p.projectStatus !== statusFilter) {
          return false;
        }
      }

      if (favoritesOnly && !p.favorite) return false;
      if (!showArchived && p.archived) return false;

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
  const sorted = useMemo(() => sortProjects(filtered, sortBy), [filtered, sortBy]);

  // 3. Group
  const groupedSections = useMemo(() => {
    if (groupBy === 'none') return null;

    const map = new Map<string, Project[]>();

    if (groupBy === 'label') {
      const noLabel = t('dashboard:groups.noLabel');
      for (const p of sorted) {
        if (!p.labels || p.labels.length === 0) {
          const list = map.get(noLabel) || [];
          list.push(p);
          map.set(noLabel, list);
        } else {
          for (const l of p.labels) {
            const list = map.get(l) || [];
            list.push(p);
            map.set(l, list);
          }
        }
      }
    } else if (groupBy === 'folder') {
      const rootLabel = t('dashboard:groups.root');
      for (const p of sorted) {
        const parts = p.localPath.split(/[/\\]/).filter(Boolean);
        const parent = parts.length > 1 ? parts[parts.length - 2] : rootLabel;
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
  }, [sorted, groupBy, t]);

  // Chunk into rows for virtualized grid when > 30 repos in flat mode
  const useVirtual = dashboardView === 'projects' && groupBy === 'none' && sorted.length > 30;
  const cols =
    layout === 'list' ? 1 : containerWidth >= 1024 ? 3 : containerWidth >= 768 ? 2 : 1;
  const virtualRows = useMemo(() => {
    if (!useVirtual) return [];
    const rows: Project[][] = [];
    for (let i = 0; i < sorted.length; i += cols) {
      rows.push(sorted.slice(i, i + cols));
    }
    return rows;
  }, [useVirtual, sorted, cols]);

  const rowVirtualizer = useVirtualizer({
    count: virtualRows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => (density === 'detail' ? 236 : 186),
    overscan: 4,
    enabled: useVirtual,
  });

  useEffect(() => {
    if (useVirtual) {
      rowVirtualizer.measure();
    }
  }, [useVirtual, cols, density, layout, rowVirtualizer]);

  const activityItems = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const aTime = a.lastActivity ? new Date(a.lastActivity).getTime() : 0;
      const bTime = b.lastActivity ? new Date(b.lastActivity).getTime() : 0;
      return bTime - aTime;
    });
  }, [filtered]);

  const containerClass =
    layout === 'grid'
      ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5'
      : 'flex flex-col gap-3';

  return (
    <div
      ref={scrollContainerRef}
      data-dashboard-scroll="true"
      className="flex-1 flex flex-col min-h-0 bg-gray-50 dark:bg-gray-950 overflow-y-auto"
    >
      <FilterToolbar filteredCount={filtered.length} totalCount={projects.length} />

      <main className="flex-1 p-4 pb-24">
        {loading && projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
            <RefreshCw className="w-6 h-6 animate-spin text-teal-600" />
            <p className="text-xs">{t('dashboard:empty.loading')}</p>
          </div>
        ) : projects.length === 0 ? (
          <div className="max-w-md mx-auto py-20 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 mx-auto flex items-center justify-center">
              <FolderGit2 className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">
                {t('dashboard:empty.title')}
              </h3>
              <p className="text-xs text-gray-500 mt-1">{t('dashboard:empty.description')}</p>
            </div>
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>{t('dashboard:empty.cta')}</span>
            </button>
          </div>
        ) : sorted.length === 0 ? (
          <div className="max-w-sm mx-auto py-20 text-center space-y-3">
            <Search className="w-8 h-8 text-gray-400 mx-auto" />
            <p className="text-xs text-gray-500">{t('dashboard:empty.noMatch')}</p>
          </div>
        ) : dashboardView === 'activity' ? (
          <div className="max-w-3xl mx-auto space-y-2">
            {activityItems.map((p) => {
              const dirty = p.gitStatus?.uncommittedFiles ?? 0;
              const ahead = p.gitStatus?.unpushedCommits ?? 0;
              return (
                <div
                  key={p.id}
                  onClick={() => openRepoTab(p)}
                  className="flex items-center justify-between p-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl hover:border-teal-400 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Clock className="w-4 h-4 text-teal-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-gray-900 dark:text-gray-100">
                          {p.name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                          <GitBranch className="w-2.5 h-2.5" />
                          {p.gitStatus?.currentBranch || 'HEAD'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-400 truncate font-mono mt-0.5">
                        {p.localPath}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-xs">
                    {dirty > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 font-mono text-[11px] font-semibold">
                        {t('dashboard:views.dirtyBadge', { count: dirty })}
                      </span>
                    )}
                    {ahead > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-300 font-mono text-[11px] font-semibold">
                        ↑{ahead}
                      </span>
                    )}
                    <span className="text-[11px] text-gray-400 font-mono">
                      {p.lastActivity
                        ? formatDateTime(p.lastActivity)
                        : t('common:time.noCommitDate')}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-gray-400" />
                  </div>
                </div>
              );
            })}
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
        ) : useVirtual ? (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const rowProjects = virtualRows[virtualRow.index] ?? [];
              const hasActiveDragCard = rowProjects.some(
                (p) => p.id === draggingProjectId || p.id === dragOverProjectId
              );
              const gridColsClass =
                cols === 3 ? 'grid-cols-3' : cols === 2 ? 'grid-cols-2' : 'grid-cols-1';
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    zIndex: hasActiveDragCard ? 40 : undefined,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={
                    layout === 'grid'
                      ? `grid ${gridColsClass} gap-3.5 pb-3.5`
                      : 'pb-3'
                  }
                >
                  {rowProjects.map((p) => (
                    <ProjectCard key={p.id} project={p} />
                  ))}
                </div>
              );
            })}
          </div>
        ) : (
          <div className={containerClass}>
            {sorted.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </main>

      <BulkDock />
      <AddProjectModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

      {/* Translucent Drag Mode Backdrop + Top Banner + Ghost Pill */}
      {draggingProjectId && (
        <>
          <div className="fixed inset-0 z-30 pointer-events-none bg-slate-900/20 dark:bg-black/45 backdrop-blur-[1px]" />
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 py-2 rounded-full bg-teal-600/95 text-white text-xs font-semibold shadow-xl border border-teal-400/50 flex items-center gap-2 backdrop-blur-xs">
            <Move className="w-3.5 h-3.5 shrink-0" />
            <span>{t('dashboard:card.dragModeBanner')}</span>
          </div>
        </>
      )}

      {dragCursor && (
        <div
          style={{
            left: dragCursor.x + 14,
            top: dragCursor.y + 14,
          }}
          className="fixed pointer-events-none z-50 px-3 py-1.5 rounded-lg bg-gray-900/95 dark:bg-gray-800/95 text-white text-xs font-semibold shadow-xl border border-teal-500/60 flex items-center gap-1.5 backdrop-blur-xs"
        >
          <Move className="w-3.5 h-3.5 text-teal-400" />
          <span>{dragCursor.title}</span>
        </div>
      )}
    </div>
  );
}
