import { useState, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { labelCatalog, labelColorClass } from '../../lib/labels';
import { Tooltip } from '../common/Tooltip';
import type { BoardGroupBy, BoardSortBy } from '../../lib/dashboardView';
import type { ProjectStatus } from '../../types';
import {
  Search,
  Filter,
  Tag,
  Star,
  Archive,
  ChevronDown,
  X,
  Check,
  Layers,
  ArrowUpDown,
  FolderGit2,
  Activity,
  ShieldCheck,
  Palette,
} from 'lucide-react';

const IS_MAC = navigator.userAgent.includes('Mac');
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

interface FilterToolbarProps {
  filteredCount: number;
  totalCount: number;
  onOpenHygiene?: () => void;
  onOpenStatusLegend?: () => void;
}

export function FilterToolbar({
  filteredCount,
  totalCount,
  onOpenHygiene,
  onOpenStatusLegend,
}: FilterToolbarProps) {
  const { t } = useTranslation('dashboard');
  const {
    projects,
    dashboardView,
    setDashboardView,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    selectedLabels,
    setSelectedLabels,
    labelMatchMode,
    setLabelMatchMode,
    favoritesOnly,
    setFavoritesOnly,
    showArchived,
    setShowArchived,
    sortBy,
    setSortBy,
    density,
    setDensity,
    layout,
    setLayout,
    groupBy,
    setGroupBy,
  } = useWorkspaceStore(
    useShallow((s) => ({
      projects: s.projects,
      dashboardView: s.dashboardView,
      setDashboardView: s.setDashboardView,
      searchQuery: s.searchQuery,
      setSearchQuery: s.setSearchQuery,
      statusFilter: s.statusFilter,
      setStatusFilter: s.setStatusFilter,
      selectedLabels: s.selectedLabels,
      setSelectedLabels: s.setSelectedLabels,
      labelMatchMode: s.labelMatchMode,
      setLabelMatchMode: s.setLabelMatchMode,
      favoritesOnly: s.favoritesOnly,
      setFavoritesOnly: s.setFavoritesOnly,
      showArchived: s.showArchived,
      setShowArchived: s.setShowArchived,
      sortBy: s.sortBy,
      setSortBy: s.setSortBy,
      density: s.density,
      setDensity: s.setDensity,
      layout: s.layout,
      setLayout: s.setLayout,
      groupBy: s.groupBy,
      setGroupBy: s.setGroupBy,
    }))
  );

  const [labelDropdownOpen, setLabelDropdownOpen] = useState(false);
  const labelDropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const catalog = useMemo(() => labelCatalog(projects), [projects]);
  const favoriteCount = useMemo(() => projects.filter((p) => p.favorite).length, [projects]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (labelDropdownRef.current && !labelDropdownRef.current.contains(e.target as Node)) {
        setLabelDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const toggleLabel = (labelName: string) => {
    if (selectedLabels.some((l) => l.toLowerCase() === labelName.toLowerCase())) {
      setSelectedLabels(selectedLabels.filter((l) => l.toLowerCase() !== labelName.toLowerCase()));
    } else {
      setSelectedLabels([...selectedLabels, labelName]);
    }
  };

  return (
    <div className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-2 sticky top-0 z-10 space-y-2">
      {/* Top Sub-header: Count + Projects / Activity switch */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center bg-gray-100 dark:bg-gray-800 p-0.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs">
            <button
              type="button"
              onClick={() => setDashboardView('projects')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors ${
                dashboardView === 'projects'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs font-semibold'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <FolderGit2 className="w-3.5 h-3.5 text-teal-600" />
              <span>{t('views.projects')}</span>
            </button>
            <button
              type="button"
              onClick={() => setDashboardView('activity')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors ${
                dashboardView === 'activity'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs font-semibold'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-teal-600" />
              <span>{t('views.activity')}</span>
            </button>
          </div>

          <span className="text-xs text-gray-500 dark:text-gray-400 font-medium tabular-nums">
            {t('views.countSummary', { filtered: filteredCount, total: totalCount })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onOpenStatusLegend && (
            <Tooltip content={t('statusLegend.buttonTooltip')} placement="bottom">
              <button
                type="button"
                onClick={onOpenStatusLegend}
                aria-label={t('statusLegend.buttonTooltip')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-gray-200 dark:border-gray-700 hover:border-teal-300 dark:hover:border-teal-700 text-gray-700 dark:text-gray-300 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
              >
                <Palette className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>{t('statusLegend.button')}</span>
              </button>
            </Tooltip>
          )}

          {onOpenHygiene && (
            <Tooltip content={t('hygiene.buttonTooltip')} placement="bottom">
              <button
                type="button"
                onClick={onOpenHygiene}
                aria-label={t('hygiene.buttonTooltip')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-gray-200 dark:border-gray-700 hover:border-teal-300 dark:hover:border-teal-700 text-gray-700 dark:text-gray-300 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>{t('hygiene.button')}</span>
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Search Input */}
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            ref={searchInputRef}
            id="project-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('toolbar.searchPlaceholder', { mod: MOD })}
            className="w-full h-8 pl-8 pr-8 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-teal-500 focus:border-teal-500 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Status Filter */}
        <div className="relative">
          <Filter className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | 'all')}
            className="h-8 pl-8 pr-7 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md text-gray-800 dark:text-gray-200 appearance-none cursor-pointer focus:outline-none focus:ring-1 focus:ring-teal-500"
          >
            <option value="all">{t('toolbar.status.all')}</option>
            <option value="dirty">{t('toolbar.status.dirty')}</option>
            <option value="needs_push">{t('toolbar.status.needsPush')}</option>
            <option value="needs_pull">{t('toolbar.status.needsPull')}</option>
            <option value="needs_sync">{t('toolbar.status.needsSync')}</option>
            <option value="diverged">{t('toolbar.status.diverged')}</option>
            <option value="synced">{t('toolbar.status.synced')}</option>
            <option value="ready">{t('toolbar.status.ready')}</option>
            <option value="local_only">{t('toolbar.status.localOnly')}</option>
            <option value="not_configured">{t('toolbar.status.notConfigured')}</option>
            <option value="error">{t('toolbar.status.error')}</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
        </div>

        {/* Labels Filter Dropdown */}
        <div className="relative" ref={labelDropdownRef}>
          <button
            type="button"
            aria-expanded={labelDropdownOpen}
            onClick={() => setLabelDropdownOpen(!labelDropdownOpen)}
            className={`h-8 px-2.5 flex items-center gap-1.5 text-xs rounded-md border transition-colors ${
              selectedLabels.length > 0
                ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300'
                : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>{t('toolbar.labels')}</span>
            {selectedLabels.length > 0 && (
              <span className="w-4 h-4 rounded-full bg-teal-600 text-white text-[10px] flex items-center justify-center font-bold">
                {selectedLabels.length}
              </span>
            )}
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {labelDropdownOpen && (
            <div className="absolute left-0 mt-1 w-64 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-30 flex flex-col max-h-72 overflow-hidden">
              <div className="shrink-0 px-3 py-2 border-b border-gray-100 dark:border-gray-700/80 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('toolbar.filterByLabel')}
                </span>
                <div
                  className="inline-flex items-center rounded-md bg-gray-100 dark:bg-gray-900/70 p-0.5 border border-gray-200 dark:border-gray-700 text-[10px]"
                  role="group"
                  aria-label={t('toolbar.labelMatchModeLabel')}
                >
                  <button
                    type="button"
                    aria-pressed={labelMatchMode === 'any'}
                    title={t('toolbar.labelMatchAnyTooltip')}
                    onClick={() => setLabelMatchMode('any')}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      labelMatchMode === 'any'
                        ? 'bg-white dark:bg-gray-800 text-teal-700 dark:text-teal-300 font-semibold shadow-2xs'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                    }`}
                  >
                    {t('toolbar.labelMatchAny')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={labelMatchMode === 'all'}
                    title={t('toolbar.labelMatchAllTooltip')}
                    onClick={() => setLabelMatchMode('all')}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      labelMatchMode === 'all'
                        ? 'bg-white dark:bg-gray-800 text-teal-700 dark:text-teal-300 font-semibold shadow-2xs'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                    }`}
                  >
                    {t('toolbar.labelMatchAll')}
                  </button>
                </div>
              </div>
              {catalog.length > 0 && (
                <div className="shrink-0 px-1.5 py-1 border-b border-gray-100 dark:border-gray-700/80">
                  <button
                    type="button"
                    aria-pressed={selectedLabels.length === 0}
                    onClick={() => setSelectedLabels([])}
                    className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between text-xs transition-colors ${
                      selectedLabels.length === 0
                        ? 'bg-teal-50/80 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 font-semibold'
                        : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                          selectedLabels.length === 0
                            ? 'bg-teal-600 border-teal-600 text-white'
                            : 'border-gray-300 dark:border-gray-600'
                        }`}
                      >
                        {selectedLabels.length === 0 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                      <span className="truncate">{t('toolbar.allLabelsTab')}</span>
                    </span>
                    <span className="text-gray-400 font-mono text-[10px] shrink-0 ml-2">
                      {projects.length}
                    </span>
                  </button>
                </div>
              )}
              <div className="flex-1 overflow-y-auto py-1">
                {catalog.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-gray-500">
                    {t('toolbar.noLabelsCreated')}
                  </div>
                ) : (
                  catalog.map((cat) => {
                    const isSelected = selectedLabels.some(
                      (l) => l.toLowerCase() === cat.name.toLowerCase()
                    );
                    return (
                      <button
                        key={cat.name}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleLabel(cat.name)}
                        className={`w-full px-3 py-1.5 flex items-center justify-between text-xs transition-colors ${
                          isSelected
                            ? 'bg-teal-50/80 dark:bg-teal-950/60 font-semibold'
                            : 'hover:bg-gray-100 dark:hover:bg-gray-700/60'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-teal-600 border-teal-600 text-white'
                                : 'border-gray-300 dark:border-gray-600'
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] border truncate ${labelColorClass(
                              cat.name
                            )}`}
                          >
                            {cat.name}
                          </span>
                        </span>
                        <span className="text-gray-400 font-mono text-[10px] shrink-0 ml-2">
                          {cat.count}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
              {selectedLabels.length > 0 && (
                <div className="shrink-0 py-1.5 px-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40">
                  <button
                    type="button"
                    onClick={() => setSelectedLabels([])}
                    className="text-xs text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium"
                  >
                    {t('toolbar.clearSelected')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Favorites Filter */}
        <Tooltip content={t('toolbar.toggleFavoritesTooltip')} placement="bottom">
          <button
            type="button"
            onClick={() => setFavoritesOnly(!favoritesOnly)}
            aria-label={t('toolbar.toggleFavoritesTooltip')}
            className={`h-8 px-2.5 flex items-center gap-1.5 text-xs rounded-md border transition-colors ${
              favoritesOnly
                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-amber-500 text-amber-500' : ''}`} />
            <span>{t('toolbar.favorites')}</span>
            {favoriteCount > 0 && (
              <span className="text-[10px] text-gray-500 font-mono">({favoriteCount})</span>
            )}
          </button>
        </Tooltip>

        {/* Archived Filter */}
        <Tooltip content={t('toolbar.toggleArchivedTooltip')} placement="bottom">
          <button
            type="button"
            onClick={() => setShowArchived(!showArchived)}
            aria-label={t('toolbar.toggleArchivedTooltip')}
            className={`h-8 px-2.5 flex items-center gap-1.5 text-xs rounded-md border transition-colors ${
              showArchived
                ? 'bg-orange-50 dark:bg-orange-950/60 border-orange-300 dark:border-orange-700 text-orange-800 dark:text-orange-300'
                : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{showArchived ? t('toolbar.withArchived') : t('toolbar.noArchived')}</span>
          </button>
        </Tooltip>

        {/* Group By Filter */}
        <div className="relative">
          <Layers className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <select
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as BoardGroupBy)}
            className="h-8 pl-8 pr-7 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md text-gray-800 dark:text-gray-200 appearance-none cursor-pointer focus:outline-none focus:ring-1 focus:ring-teal-500"
          >
            <option value="none">{t('toolbar.groupBy.none')}</option>
            <option value="label">{t('toolbar.groupBy.label')}</option>
            <option value="folder">{t('toolbar.groupBy.folder')}</option>
            <option value="host">{t('toolbar.groupBy.host')}</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
        </div>

        {/* Sort By Filter */}
        <div className="relative">
          <ArrowUpDown className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as BoardSortBy)}
            className="h-8 pl-8 pr-7 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md text-gray-800 dark:text-gray-200 appearance-none cursor-pointer focus:outline-none focus:ring-1 focus:ring-teal-500"
          >
            <option value="custom">{t('toolbar.sortBy.custom')}</option>
            <option value="favorite">{t('toolbar.sortBy.favorite')}</option>
            <option value="activity">{t('toolbar.sortBy.activity')}</option>
            <option value="name">{t('toolbar.sortBy.name')}</option>
            <option value="dirty">{t('toolbar.sortBy.dirty')}</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
        </div>

        {/* Density Segment Toggle */}
        <div className="flex h-8 items-center bg-gray-100 dark:bg-gray-800 p-0.5 rounded-md border border-gray-200 dark:border-gray-700 text-xs">
          <button
            type="button"
            onClick={() => setDensity('detail')}
            className={`px-2 py-1 rounded transition-colors ${
              density === 'detail'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs font-semibold'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('toolbar.density.detail')}
          </button>
          <button
            type="button"
            onClick={() => setDensity('simple')}
            className={`px-2 py-1 rounded transition-colors ${
              density === 'simple'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs font-semibold'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('toolbar.density.simple')}
          </button>
        </div>

        {/* Layout Segment Toggle */}
        <div className="flex h-8 items-center bg-gray-100 dark:bg-gray-800 p-0.5 rounded-md border border-gray-200 dark:border-gray-700 text-xs">
          <button
            type="button"
            onClick={() => setLayout('list')}
            className={`px-2 py-1 rounded transition-colors ${
              layout === 'list'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs font-semibold'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('toolbar.layout.list')}
          </button>
          <button
            type="button"
            onClick={() => setLayout('grid')}
            className={`px-2 py-1 rounded transition-colors ${
              layout === 'grid'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs font-semibold'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('toolbar.layout.grid')}
          </button>
        </div>
      </div>

      {/* Active Label Filter Chips & Clear All Labels Tab */}
      {selectedLabels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
          <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400 mr-0.5">
            <Tag className="w-3 h-3 text-teal-600 dark:text-teal-400" />
            <span>{t('toolbar.activeLabelsPrefix')}</span>
            <span className="px-1 py-0.2 rounded bg-gray-100 dark:bg-gray-800 text-[10px] font-medium text-gray-600 dark:text-gray-300">
              {labelMatchMode === 'all' ? t('toolbar.labelMatchAll') : t('toolbar.labelMatchAny')}
            </span>
          </span>
          {selectedLabels.map((label) => (
            <span
              key={label}
              className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md text-[11px] border font-medium ${labelColorClass(
                label
              )}`}
            >
              <span>{label}</span>
              <button
                type="button"
                onClick={() => toggleLabel(label)}
                aria-label={t('toolbar.removeLabelFilter', { label })}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setSelectedLabels([])}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-700 hover:bg-rose-50/70 dark:hover:bg-rose-950/40 transition-colors"
          >
            <X className="w-3 h-3" />
            <span>{t('toolbar.clearAllLabelsTab')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
