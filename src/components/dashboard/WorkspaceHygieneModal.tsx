import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { X, ShieldCheck, RefreshCw, Search, Sparkles } from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { formatBytes } from '../../lib/hygiene';
import { needsAttention, summarize, useHygieneStore } from '../../stores/useHygieneStore';
import { HygieneReportCard } from './HygieneReportCard';

interface WorkspaceHygieneModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function WorkspaceHygieneModal({ isOpen, onClose }: WorkspaceHygieneModalProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const { scan, baseline, loading, scanError, pending, results, rescan } = useHygieneStore(
    useShallow(({ scan, baseline, loading, scanError, pending, results, rescan }) =>
      ({ scan, baseline, loading, scanError, pending, results, rescan }))
  );
  const [filterMode, setFilterMode] = useState<'issues' | 'all'>('issues');
  const [query, setQuery] = useState('');
  const [excluded, setExcluded] = useState<Record<string, Set<string>>>({});
  const summary = useMemo(() => scan && summarize(scan.reports), [scan]);
  useEscapeKey(isOpen, onClose);

  useEffect(() => {
    if (isOpen) void rescan();
  }, [isOpen, rescan]);

  if (!isOpen) return null;
  const globalIdentityLabel = scan && (scan.globalName || scan.globalEmail)
    ? `${scan.globalName || '—'} <${scan.globalEmail || '—'}>`
    : t('dashboard:hygiene.identityNotSet');
  const reports = scan?.reports ?? [];
  const findings = reports.filter((r) => needsAttention(r) || results[r.projectId]?.length || pending[r.projectId]);
  const term = query.trim().toLowerCase();
  const displayedReports = (filterMode === 'issues' ? findings : reports).filter(
    (r) => r.projectName.toLowerCase().includes(term) || r.localPath.toLowerCase().includes(term)
  );
  const kpiSavedBytes = (baseline?.totalGitDirBytes ?? 0) - (summary?.totalGitDirBytes ?? 0);
  const kpiIdentityDelta = (baseline?.identityMismatchCount ?? 0) - (summary?.identityMismatchCount ?? 0);
  const kpiLargeDelta = (baseline?.largeRepoCount ?? 0) - (summary?.largeRepoCount ?? 0);
  const kpiStaleDelta = (baseline?.staleBranchRepoCount ?? 0) - (summary?.staleBranchRepoCount ?? 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog" aria-modal="true" aria-label={t('dashboard:hygiene.title')}
        className="w-full max-w-5xl h-[82vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {t('dashboard:hygiene.title')}
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {t('dashboard:hygiene.subtitle', { identity: globalIdentityLabel })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading || Object.keys(pending).length > 0}
              onClick={() => void rescan()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-600' : ''}`} />
              <span>{t('dashboard:hygiene.rescan')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              title={t('common:actions.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        {summary && (
          <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 grid grid-cols-2 sm:grid-cols-5 gap-2.5 shrink-0">
            <KpiMini
              label={t('dashboard:hygiene.kpi.scanned')}
              value={String(summary.scannedRepos)}
              hint={scan?.skippedFolders
                ? t('dashboard:hygiene.skippedFolders', { count: scan.skippedFolders })
                : undefined}
            />
            <KpiMini
              label={t('dashboard:hygiene.kpi.totalSize')}
              value={formatBytes(summary.totalGitDirBytes)}
              deltaLabel={kpiSavedBytes > 0 ? `-${formatBytes(kpiSavedBytes)}` : undefined}
            />
            <KpiMini
              label={t('dashboard:hygiene.kpi.identityMismatch')}
              value={String(summary.identityMismatchCount)}
              highlight={summary.identityMismatchCount > 0 ? 'amber' : 'none'}
              deltaLabel={kpiIdentityDelta > 0 ? `-${kpiIdentityDelta}` : undefined}
            />
            <KpiMini
              label={t('dashboard:hygiene.kpi.largeRepos')}
              value={String(summary.largeRepoCount)}
              highlight={summary.largeRepoCount > 0 ? 'amber' : 'none'}
              deltaLabel={kpiLargeDelta > 0 ? `-${kpiLargeDelta}` : undefined}
            />
            <KpiMini
              label={t('dashboard:hygiene.kpi.staleBranches')}
              value={String(summary.staleBranchRepoCount)}
              highlight={summary.staleBranchRepoCount > 0 ? 'teal' : 'none'}
              deltaLabel={kpiStaleDelta > 0 ? `-${kpiStaleDelta}` : undefined}
            />
          </div>
        )}

        {/* Filter Bar */}
        <div className="px-5 py-2 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-0.5 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setFilterMode('issues')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                filterMode === 'issues'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
            >
              {t('dashboard:hygiene.filterIssues', { count: findings.length })}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                filterMode === 'all'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
            >
              {t('dashboard:hygiene.filterAll', { count: reports.length })}
            </button>
          </div>
          <label className="flex min-w-0 max-w-xs items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-2.5 py-1.5 text-xs focus-within:ring-2 focus-within:ring-teal-500">
            <Search className="h-3.5 w-3.5 text-gray-400 shrink-0" />
            <input type="search" placeholder={t('dashboard:hygiene.search')} aria-label={t('dashboard:hygiene.search')}
              className="w-52 min-w-0 bg-transparent outline-none text-gray-800 placeholder:text-gray-500 dark:text-gray-100 dark:placeholder:text-gray-400" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {scanError && <div role="alert" className="px-5 py-2 text-xs text-rose-700 dark:text-rose-300 break-words">
          {t('dashboard:hygiene.scanFailed', { error: scanError })}
        </div>}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50/60 dark:bg-gray-950/40">
          {loading && !scan ? (
            <div className="h-full flex items-center justify-center text-gray-400 gap-2 text-xs">
              <RefreshCw className="w-4 h-4 animate-spin" />{t('dashboard:hygiene.scanning')}
            </div>
          ) : displayedReports.length === 0 && !scanError ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 gap-2 text-xs">
              {term ? <Search /> : <Sparkles />}
              {t(term ? 'dashboard:hygiene.noMatch' : 'dashboard:hygiene.emptyAllGood')}
            </div>
          ) : displayedReports.map((report) => (
            <HygieneReportCard key={report.projectId} report={report} onClose={onClose}
              excluded={excluded[report.projectId]}
              setExcluded={(value) => setExcluded((prev) => ({ ...prev, [report.projectId]: value }))} />
          ))}
        </div>
      </div>
    </div>
  );
}

function KpiMini({
  label,
  value,
  hint,
  highlight = 'none',
  deltaLabel,
}: {
  label: string;
  value: string;
  hint?: string;
  highlight?: 'none' | 'amber' | 'teal';
  deltaLabel?: string;
}) {
  const valueClass =
    highlight === 'amber'
      ? 'text-amber-600 dark:text-amber-400'
      : highlight === 'teal'
      ? 'text-teal-600 dark:text-teal-400'
      : 'text-gray-900 dark:text-white';

  return (
    <div title={hint} className="px-3 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800">
      <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">{label}</div>
      <div className="flex items-baseline gap-1.5 mt-0.5">
        <span className={`text-sm font-bold font-mono tabular-nums ${valueClass}`}>{value}</span>
        {deltaLabel && (
          <span className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
            ({deltaLabel})
          </span>
        )}
      </div>
    </div>
  );
}
