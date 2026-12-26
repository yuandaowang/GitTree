import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { filterProjects, groupProjects, sortProjects } from '../../lib/dashboardView';
import { onForegroundRestore } from '../../lib/foregroundRepaint';
import { playCardFlipAnimation, registerFloatingDragEl } from '../../lib/cardDragFlip';
import { FilterToolbar } from './FilterToolbar';
import { ProjectCard } from './ProjectCard';
import { ProjectGroup } from './ProjectGroup';
import { BulkDock } from './BulkDock';
import { ErrorBoundary } from '../common/ErrorBoundary';

const ActivityDashboard = lazy(() =>
  import('./ActivityDashboard').then((m) => ({ default: m.ActivityDashboard }))
);
const AddProjectModal = lazy(() =>
  import('./AddProjectModal').then((m) => ({ default: m.AddProjectModal }))
);
import {
  FolderGit2,
  Plus,
  Search,
  RefreshCw,
  Move,
} from 'lucide-react';
import type { Project } from '../../types';

interface DashboardProps {
  isAddModalOpen: boolean;
  setIsAddModalOpen: (open: boolean) => void;
  onOpenHygiene: () => void;
  onOpenStatusLegend: () => void;
}

export function Dashboard({
  isAddModalOpen,
  setIsAddModalOpen,
  onOpenHygiene,
  onOpenStatusLegend,
}: DashboardProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const {
    projects,
    loading,
    dashboardView,
    setDashboardView,
    openRepoTab,
    searchQuery,
    worktreeFilter,
    syncFilter,
    selectedLabels,
    labelMatchMode,
    favoritesOnly,
    showArchived,
    sortBy,
    layout,
    density,
    groupBy,
    draggingProjectId,
    dragCursor,
  } = useWorkspaceStore(
    useShallow((s) => ({
      projects: s.projects,
      loading: s.loading,
      dashboardView: s.dashboardView,
      setDashboardView: s.setDashboardView,
      openRepoTab: s.openRepoTab,
      searchQuery: s.searchQuery,
      worktreeFilter: s.worktreeFilter,
      syncFilter: s.syncFilter,
      selectedLabels: s.selectedLabels,
      labelMatchMode: s.labelMatchMode,
      favoritesOnly: s.favoritesOnly,
      showArchived: s.showArchived,
      sortBy: s.sortBy,
      layout: s.layout,
      density: s.density,
      groupBy: s.groupBy,
      draggingProjectId: s.draggingProjectId,
      dragCursor: s.dragCursor,
    }))
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const floatingWrapperRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 1. Filter
  const filtered = useMemo(
    () =>
      filterProjects(projects, {
        searchQuery,
        worktreeFilter,
        syncFilter,
        selectedLabels,
        labelMatchMode,
        favoritesOnly,
        showArchived,
      }),
    [
      projects,
      searchQuery,
      worktreeFilter,
      syncFilter,
      favoritesOnly,
      showArchived,
      selectedLabels,
      labelMatchMode,
    ]
  );

  // 2. Sort
  const sorted = useMemo(() => sortProjects(filtered, sortBy), [filtered, sortBy]);

  // Register floating cloned card element for zero-rerender pointer tracking
  useEffect(() => {
    if (!dragCursor) {
      registerFloatingDragEl(null, 0, 0);
      return;
    }
    registerFloatingDragEl(floatingWrapperRef.current, dragCursor.offsetX, dragCursor.offsetY);
    return () => {
      registerFloatingDragEl(null, 0, 0);
    };
  }, [dragCursor]);

  const draggedProject = useMemo(
    () => (draggingProjectId ? projects.find((p) => p.id === draggingProjectId) ?? null : null),
    [projects, draggingProjectId]
  );

  // 3. Group
  const groupedSections = useMemo(
    () =>
      groupProjects(sorted, groupBy, {
        noLabel: t('dashboard:groups.noLabel'),
        root: t('dashboard:groups.root'),
      }),
    [sorted, groupBy, t]
  );

  // Play FLIP position transition whenever live reorder updates the visible cards
  useLayoutEffect(() => {
    playCardFlipAnimation(scrollContainerRef.current);
  }, [sorted, groupedSections]);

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
    estimateSize: () => (density === 'detail' ? 268 : 186),
    overscan: 4,
    enabled: useVirtual,
  });

  useEffect(() => {
    if (useVirtual) {
      rowVirtualizer.measure();
    }
  }, [useVirtual, cols, density, layout, rowVirtualizer]);

  useEffect(() => {
    return onForegroundRestore(() => {
      const el = scrollContainerRef.current;
      if (useVirtual && el && el.clientWidth > 0 && el.clientHeight > 0) {
        rowVirtualizer.measure();
      }
    });
  }, [useVirtual, rowVirtualizer]);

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
      <FilterToolbar
        filteredCount={filtered.length}
        totalCount={projects.length}
        onOpenHygiene={onOpenHygiene}
        onOpenStatusLegend={onOpenStatusLegend}
      />

      <main data-repaint-surface="true" className="flex-1 p-4 pb-24">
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
          <ErrorBoundary
            resetKey={dashboardView}
            onRecover={() => setDashboardView('projects')}
          >
            <Suspense
              fallback={
                <div className="flex flex-col items-center justify-center py-20 text-gray-400">
                  <RefreshCw className="w-5 h-5 animate-spin text-teal-600" />
                </div>
              }
            >
              <ActivityDashboard filteredProjects={filtered} onOpenProject={openRepoTab} />
            </Suspense>
          </ErrorBoundary>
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
              const hasActiveDragCard = rowProjects.some((p) => p.id === draggingProjectId);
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
                  {rowProjects.map((p, idx) => (
                    <ProjectCard
                      key={p.id}
                      project={p}
                      isLastCard={
                        virtualRow.index === virtualRows.length - 1 &&
                        idx === rowProjects.length - 1
                      }
                    />
                  ))}
                </div>
              );
            })}
          </div>
        ) : (
          <div className={containerClass}>
            {sorted.map((p, idx) => (
              <ProjectCard key={p.id} project={p} isLastCard={idx === sorted.length - 1} />
            ))}
          </div>
        )}
      </main>

      <BulkDock />
      {isAddModalOpen && (
        <Suspense fallback={null}>
          <AddProjectModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />
        </Suspense>
      )}

      {/* Light Floating Top Hint Pill + Smooth Floating Card Clone */}
      {draggingProjectId && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-3.5 py-1.5 rounded-full bg-teal-600/95 text-white text-[11px] font-semibold shadow-lg border border-teal-400/50 flex items-center gap-1.5 backdrop-blur-xs">
          <Move className="w-3.5 h-3.5 shrink-0" />
          <span>{t('dashboard:card.dragModeBanner')}</span>
        </div>
      )}

      {dragCursor && draggedProject && (
        <div
          ref={floatingWrapperRef}
          data-floating-clone="true"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: dragCursor.width,
            transform: `translate3d(${dragCursor.x - dragCursor.offsetX}px, ${dragCursor.y - dragCursor.offsetY}px, 0)`,
          }}
          className="pointer-events-none z-50 will-change-transform"
        >
          <div className="scale-[1.03] rotate-[1.2deg] shadow-2xl rounded-xl ring-2 ring-teal-500/70">
            <ProjectCard project={draggedProject} isFloatingClone />
          </div>
        </div>
      )}
    </div>
  );
}
