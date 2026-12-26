import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { filterProjects } from '../../lib/dashboardView';
import {
  Upload,
  Download,
  RefreshCw,
  CheckSquare,
  Square,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

export function BulkDock() {
  const { t } = useTranslation('dashboard');
  const {
    selectedProjectIds,
    projects,
    searchQuery,
    worktreeFilter,
    syncFilter,
    selectedLabels,
    labelMatchMode,
    favoritesOnly,
    showArchived,
    selectAll,
    clearSelection,
    bulkRunning,
    bulkResults,
    clearBulkResults,
    runBulkFetch,
    runBulkPull,
    runBulkPush,
  } = useWorkspaceStore(
    useShallow((s) => ({
      selectedProjectIds: s.selectedProjectIds,
      projects: s.projects,
      searchQuery: s.searchQuery,
      worktreeFilter: s.worktreeFilter,
      syncFilter: s.syncFilter,
      selectedLabels: s.selectedLabels,
      labelMatchMode: s.labelMatchMode,
      favoritesOnly: s.favoritesOnly,
      showArchived: s.showArchived,
      selectAll: s.selectAll,
      clearSelection: s.clearSelection,
      bulkRunning: s.bulkRunning,
      bulkResults: s.bulkResults,
      clearBulkResults: s.clearBulkResults,
      runBulkFetch: s.runBulkFetch,
      runBulkPull: s.runBulkPull,
      runBulkPush: s.runBulkPush,
    }))
  );

  const count = selectedProjectIds.size;
  if (count === 0 && !bulkResults) return null;

  return (
    <div className="fixed bottom-4 inset-x-0 z-30 flex flex-col items-center pointer-events-none px-4">
      {/* Results Drawer if present */}
      {bulkResults && (
        <div className="pointer-events-auto mb-2 w-full max-w-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl p-3 max-h-56 overflow-y-auto">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-gray-700 mb-2">
            <span className="text-xs font-bold text-gray-900 dark:text-gray-100">
              {t('bulk.resultsTitle', { count: bulkResults.length })}
            </span>
            <button
              type="button"
              onClick={clearBulkResults}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1.5">
            {bulkResults.map((res) => (
              <div
                key={res.projectId}
                className="flex items-start justify-between text-xs py-1 px-2 rounded bg-gray-50 dark:bg-gray-900/60"
              >
                <div className="flex items-center gap-2">
                  {res.success ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  )}
                  <span className="font-semibold">{res.name}</span>
                </div>
                <span className="text-gray-500 truncate max-w-xs text-right text-[11px]">
                  {res.message}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Bar */}
      {count > 0 && (
        <div className="pointer-events-auto bg-gray-900 dark:bg-gray-800 text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-gray-700/60 flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2 pr-2 border-r border-gray-700">
            <span className="font-bold text-teal-400 font-mono">{count}</span>
            <span className="text-gray-300">{t('bulk.selected')}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                selectAll(
                  filterProjects(projects, {
                    searchQuery,
                    worktreeFilter,
                    syncFilter,
                    selectedLabels,
                    labelMatchMode,
                    favoritesOnly,
                    showArchived,
                  }).map((p) => p.id)
                )
              }
              className="p-1 hover:text-teal-300 flex items-center gap-1 text-[11px] text-gray-300 transition-colors"
            >
              <CheckSquare className="w-3 h-3" />
              <span>{t('bulk.all')}</span>
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="p-1 hover:text-rose-300 flex items-center gap-1 text-[11px] text-gray-300 transition-colors"
            >
              <Square className="w-3 h-3" />
              <span>{t('bulk.none')}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runBulkFetch()}
              disabled={bulkRunning}
              className="flex items-center gap-1 px-3 py-1.5 bg-gray-800 dark:bg-gray-700 hover:bg-gray-700 dark:hover:bg-gray-600 rounded-lg text-white font-medium transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${bulkRunning ? 'animate-spin' : ''}`} />
              <span>{t('bulk.fetchAll')}</span>
            </button>

            <button
              type="button"
              onClick={() => void runBulkPull()}
              disabled={bulkRunning}
              className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 rounded-lg text-white font-medium transition-colors disabled:opacity-50"
              title={t('bulk.pullSafeTooltip')}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('bulk.pullSafe')}</span>
            </button>

            <button
              type="button"
              onClick={() => void runBulkPush()}
              disabled={bulkRunning}
              className="flex items-center gap-1 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 rounded-lg text-white font-medium transition-colors disabled:opacity-50"
              title={t('bulk.pushAllTooltip')}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t('bulk.pushAll')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
