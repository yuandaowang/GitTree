import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { Palette, Filter, X } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import {
  STATUS_LEGEND_GROUPS,
  TONE_STYLES,
  resolveProjectStatusStyle,
  type ProjectCardTone,
} from '../../lib/projectStatus';

interface StatusLegendModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function StatusLegendModal({ isOpen, onClose }: StatusLegendModalProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const { projects, statusFilter, setStatusFilter, setDashboardView } = useWorkspaceStore(
    useShallow((s) => ({
      projects: s.projects,
      statusFilter: s.statusFilter,
      setStatusFilter: s.setStatusFilter,
      setDashboardView: s.setDashboardView,
    }))
  );

  useEscapeKey(isOpen, onClose);

  const toneCounts = useMemo(() => {
    const counts: Record<ProjectCardTone, number> = {
      synced: 0,
      dirty: 0,
      needs_push: 0,
      needs_pull: 0,
      needs_sync: 0,
      diverged: 0,
      error: 0,
      ready: 0,
      local_only: 0,
      not_configured: 0,
    };
    if (!isOpen) return counts;
    for (const project of projects) {
      const { tone } = resolveProjectStatusStyle(project);
      counts[tone] += 1;
    }
    return counts;
  }, [isOpen, projects]);

  if (!isOpen) return null;

  const totalStates = STATUS_LEGEND_GROUPS.reduce((sum, g) => sum + g.tones.length, 0);

  const handleSelectTone = (tone: ProjectCardTone) => {
    setStatusFilter(tone);
    setDashboardView('projects');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-start justify-center pt-[10vh] px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-legend-title"
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[76vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar (matches CommandPalette framing) */}
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-gray-200 dark:border-gray-800">
          <div className="flex items-start gap-2.5 min-w-0">
            <Palette className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2
                id="status-legend-title"
                className="text-sm font-semibold text-gray-900 dark:text-gray-100"
              >
                {t('dashboard:statusLegend.title')}
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                {t('dashboard:statusLegend.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-500 font-mono">
              ESC
            </kbd>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common:actions.close')}
              title={t('common:actions.close')}
              className="p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Grouped Status Legend List */}
        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {STATUS_LEGEND_GROUPS.map((section) => (
            <div key={section.group}>
              <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                {t(`dashboard:statusLegend.groups.${section.group}`)}
              </div>
              <div className="space-y-0.5">
                {section.tones.map((tone) => {
                  const style = TONE_STYLES[tone];
                  const count = toneCounts[tone];
                  const isActiveFilter = statusFilter === tone;

                  return (
                    <button
                      key={tone}
                      type="button"
                      onClick={() => handleSelectTone(tone)}
                      className={`group w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors ${
                        isActiveFilter
                          ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-100'
                          : 'text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800/70'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Mini Card Left Bar + Branch Dot Preview */}
                        <div
                          className={`w-8 h-8 rounded-md bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 border-l-4 ${style.borderClass} flex items-center justify-center shrink-0 shadow-2xs`}
                          aria-hidden="true"
                        >
                          <span className={`w-2 h-2 rounded-full ${style.dotClass}`} />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-medium">
                              {t(`dashboard:statusLegend.items.${tone}.title`)}
                            </span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-medium bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200/70 dark:border-gray-700">
                              <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} />
                              {t(`dashboard:statusLegend.items.${tone}.color`)}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                            {t(`dashboard:statusLegend.items.${tone}.description`)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {count > 0 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-mono tabular-nums">
                            {t('dashboard:statusLegend.repoCount', { count })}
                          </span>
                        )}
                        <Filter
                          className={`w-3.5 h-3.5 transition-opacity ${
                            isActiveFilter
                              ? 'text-teal-600 dark:text-teal-400 opacity-100'
                              : 'text-gray-400 opacity-0 group-hover:opacity-100'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer Hints (matches CommandPalette footer) */}
        <div className="px-4 py-2 border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-950/50 flex items-center justify-between text-[11px] text-gray-500">
          <div className="flex items-center gap-3">
            <span>{t('dashboard:statusLegend.filterHint')}</span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">
                ESC
              </kbd>
              {t('common:commandPalette.hintClose')}
            </span>
          </div>
          <span className="font-mono text-[10px] text-gray-400">
            {t('dashboard:statusLegend.totalStates', { count: totalStates })}
          </span>
        </div>
      </div>
    </div>
  );
}
