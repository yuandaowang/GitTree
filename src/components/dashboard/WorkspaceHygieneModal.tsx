import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  X,
  ShieldCheck,
  RefreshCw,
  HardDrive,
  UserCheck,
  GitBranch,
  Trash2,
  Sparkles,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import type { RepoHygieneReport, WorkspaceHygieneSummary } from '../../types';
import { tauriApi } from '../../lib/tauri';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';

interface WorkspaceHygieneModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type HygieneActionDiff =
  | {
      kind: 'gc';
      beforeBytes: number;
      afterBytes: number;
    }
  | {
      kind: 'identity';
      beforeIdentity: string;
      afterIdentity: string;
    }
  | {
      kind: 'branches';
      scope: 'merged' | 'gone';
      beforeCount: number;
      afterCount: number;
      deletedBranches: string[];
      failedCount: number;
    };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function hasAttention(r: RepoHygieneReport): boolean {
  return (
    r.identityMismatch ||
    r.largeGitDir ||
    r.mergedStaleBranches.length > 0 ||
    r.goneUpstreamBranches.length > 0 ||
    Boolean(r.error)
  );
}

export function WorkspaceHygieneModal({ isOpen, onClose }: WorkspaceHygieneModalProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const { projects, openRepoTab, refreshSingleProject } = useWorkspaceStore(
    useShallow((s) => ({
      projects: s.projects,
      openRepoTab: s.openRepoTab,
      refreshSingleProject: s.refreshSingleProject,
    }))
  );

  const [summary, setSummary] = useState<WorkspaceHygieneSummary | null>(null);
  const [baselineSummary, setBaselineSummary] = useState<WorkspaceHygieneSummary | null>(null);
  const [changeLog, setChangeLog] = useState<Record<string, HygieneActionDiff[]>>({});
  const [loading, setLoading] = useState(false);
  const [filterMode, setFilterMode] = useState<'issues' | 'all'>('issues');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const runScan = useCallback(
    async (opts?: { resetBaseline?: boolean }): Promise<WorkspaceHygieneSummary | null> => {
      setLoading(true);
      try {
        const res = await tauriApi.scanWorkspaceHygiene();
        setSummary(res);
        if (opts?.resetBaseline) {
          setBaselineSummary(res);
          setChangeLog({});
        } else {
          setBaselineSummary((prev) => prev ?? res);
        }
        return res;
      } catch (e: unknown) {
        toast.error(t('dashboard:hygiene.toast.scanFailed', { error: String(e) }));
        return null;
      } finally {
        setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    if (!isOpen) return;
    void runScan({ resetBaseline: true });
  }, [isOpen, runScan]);

  const recordProjectChange = useCallback((projectId: string, diff: HygieneActionDiff) => {
    setChangeLog((prev) => {
      const existing = (prev[projectId] ?? []).filter((item) => {
        if (item.kind !== diff.kind) return true;
        if (item.kind === 'branches' && diff.kind === 'branches') {
          return item.scope !== diff.scope;
        }
        return false;
      });
      return {
        ...prev,
        [projectId]: [diff, ...existing],
      };
    });
  }, []);

  const issueReports = useMemo(
    () => (summary?.reports ?? []).filter(hasAttention),
    [summary]
  );

  const displayedReports = useMemo(() => {
    if (!summary) return [];
    if (filterMode === 'all') return summary.reports;
    return summary.reports.filter(
      (r) => hasAttention(r) || (changeLog[r.projectId]?.length ?? 0) > 0
    );
  }, [summary, filterMode, changeLog]);

  if (!isOpen) return null;

  const formatIdentityPair = (name?: string | null, email?: string | null) =>
    `${name || '—'} <${email || '—'}>`;

  const globalIdentityLabel =
    summary && (summary.globalName || summary.globalEmail)
      ? formatIdentityPair(summary.globalName, summary.globalEmail)
      : t('dashboard:hygiene.identityNotSet');

  const handleRunGc = async (report: RepoHygieneReport) => {
    const key = `gc-${report.projectId}`;
    const beforeBytes = report.gitDirSizeBytes;
    setBusyKey(key);
    try {
      const res = await tauriApi.gitRunGc(report.localPath);
      if (res.success) {
        const nextSummary = await runScan();
        const afterReport = nextSummary?.reports.find((r) => r.projectId === report.projectId);
        const afterBytes = afterReport?.gitDirSizeBytes ?? beforeBytes;
        recordProjectChange(report.projectId, {
          kind: 'gc',
          beforeBytes,
          afterBytes,
        });
        const saved = beforeBytes > afterBytes ? beforeBytes - afterBytes : 0;
        toast.success(
          saved > 0
            ? t('dashboard:hygiene.toast.gcDoneWithDiff', {
                name: report.projectName,
                before: formatBytes(beforeBytes),
                after: formatBytes(afterBytes),
                saved: formatBytes(saved),
              })
            : t('dashboard:hygiene.toast.gcDoneNoChange', {
                name: report.projectName,
                size: formatBytes(afterBytes),
              })
        );
      } else {
        toast.error(t('dashboard:hygiene.toast.gcFailed', { error: res.stderr || res.stdout }));
      }
    } catch (e: unknown) {
      toast.error(t('dashboard:hygiene.toast.gcFailed', { error: String(e) }));
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnsetIdentity = async (report: RepoHygieneReport) => {
    const key = `id-${report.projectId}`;
    const beforeIdentity = formatIdentityPair(report.localUserName, report.localUserEmail);
    setBusyKey(key);
    try {
      const res = await tauriApi.gitUnsetLocalIdentity(report.localPath);
      if (res.success) {
        const nextSummary = await runScan();
        const afterReport = nextSummary?.reports.find((r) => r.projectId === report.projectId);
        const afterIdentity =
          afterReport?.localUserName || afterReport?.localUserEmail
            ? formatIdentityPair(afterReport.localUserName, afterReport.localUserEmail)
            : nextSummary && (nextSummary.globalName || nextSummary.globalEmail)
            ? formatIdentityPair(nextSummary.globalName, nextSummary.globalEmail)
            : t('dashboard:hygiene.identityNotSet');
        recordProjectChange(report.projectId, {
          kind: 'identity',
          beforeIdentity,
          afterIdentity,
        });
        toast.success(t('dashboard:hygiene.toast.identityReset', { name: report.projectName }));
      } else {
        toast.error(
          t('dashboard:hygiene.toast.identityFailed', { error: res.stderr || res.stdout })
        );
      }
    } catch (e: unknown) {
      toast.error(t('dashboard:hygiene.toast.identityFailed', { error: String(e) }));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCleanBranches = async (
    report: RepoHygieneReport,
    scope: 'merged' | 'gone'
  ) => {
    const branches =
      scope === 'merged' ? report.mergedStaleBranches : report.goneUpstreamBranches;
    if (branches.length === 0) return;

    const ok = await confirmDialog({
      title: t(
        scope === 'merged'
          ? 'dashboard:hygiene.actions.cleanMerged'
          : 'dashboard:hygiene.actions.cleanGone',
        { count: branches.length }
      ),
      message: t(
        scope === 'merged'
          ? 'dashboard:hygiene.confirmCleanMerged'
          : 'dashboard:hygiene.confirmCleanGone',
        {
          name: report.projectName,
          count: branches.length,
          branches: branches.join(', '),
        }
      ),
      danger: true,
    });
    if (!ok) return;

    const key = `${scope}-${report.projectId}`;
    const beforeCount = branches.length;
    setBusyKey(key);
    try {
      const deletedBranches: string[] = [];
      let failedCount = 0;
      const forceDelete = scope === 'gone';
      for (const b of branches) {
        const res = await tauriApi.gitDeleteBranch(report.localPath, b, forceDelete);
        if (res.success) {
          deletedBranches.push(b);
        } else {
          failedCount += 1;
        }
      }
      if (deletedBranches.length > 0) {
        toast.success(
          t('dashboard:hygiene.toast.cleanedBranches', {
            name: report.projectName,
            count: deletedBranches.length,
          })
        );
        void refreshSingleProject(report.projectId, true);
      } else if (failedCount > 0) {
        toast.error(
          t('dashboard:hygiene.toast.cleanBranchesNoneDeleted', { name: report.projectName })
        );
      }
      const nextSummary = await runScan();
      const afterReport = nextSummary?.reports.find((r) => r.projectId === report.projectId);
      const afterRemaining =
        scope === 'merged'
          ? afterReport?.mergedStaleBranches.length
          : afterReport?.goneUpstreamBranches.length;
      recordProjectChange(report.projectId, {
        kind: 'branches',
        scope,
        beforeCount,
        afterCount: afterRemaining ?? Math.max(0, beforeCount - deletedBranches.length),
        deletedBranches,
        failedCount,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const kpiSavedBytes =
    summary && baselineSummary && baselineSummary.totalGitDirBytes > summary.totalGitDirBytes
      ? baselineSummary.totalGitDirBytes - summary.totalGitDirBytes
      : 0;
  const kpiIdentityDelta =
    summary && baselineSummary
      ? baselineSummary.identityMismatchCount - summary.identityMismatchCount
      : 0;
  const kpiLargeDelta =
    summary && baselineSummary ? baselineSummary.largeRepoCount - summary.largeRepoCount : 0;
  const kpiStaleDelta =
    summary && baselineSummary
      ? baselineSummary.staleBranchRepoCount - summary.staleBranchRepoCount
      : 0;

  const handleOpenRepo = (projectId: string) => {
    const proj = projects.find((p) => p.id === projectId);
    if (!proj) return;
    onClose();
    openRepoTab(proj);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[78vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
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
              disabled={loading}
              onClick={() => void runScan({ resetBaseline: true })}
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
              highlight={summary.largeRepoCount > 0 ? 'rose' : 'none'}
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
        <div className="px-5 py-2 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between shrink-0">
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
              {t('dashboard:hygiene.filterIssues', { count: issueReports.length })}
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
              {t('dashboard:hygiene.filterAll', { count: summary?.reports.length ?? 0 })}
            </button>
          </div>
        </div>

        {/* Reports List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {loading && !summary ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-teal-600" />
              <span className="text-xs">{t('dashboard:hygiene.scanning')}</span>
            </div>
          ) : displayedReports.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 gap-2 py-10">
              <Sparkles className="w-8 h-8 text-emerald-500/70" />
              <p className="text-xs">{t('dashboard:hygiene.emptyAllGood')}</p>
            </div>
          ) : (
            displayedReports.map((report) => {
              const sizeStr = formatBytes(report.gitDirSizeBytes);
              const repoChanges = changeLog[report.projectId] ?? [];
              const isResolved = !hasAttention(report) && repoChanges.length > 0;
              const isBusy =
                busyKey === `gc-${report.projectId}` ||
                busyKey === `id-${report.projectId}` ||
                busyKey === `merged-${report.projectId}` ||
                busyKey === `gone-${report.projectId}`;

              return (
                <div
                  key={report.projectId}
                  className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isResolved
                      ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60'
                  }`}
                >
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-gray-900 dark:text-white">
                        {report.projectName}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                        .git: {sizeStr}
                      </span>
                      {isResolved && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-semibold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{t('dashboard:hygiene.badges.resolved')}</span>
                        </span>
                      )}
                      {report.identityMismatch && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-medium">
                          {t('dashboard:hygiene.badges.identity')}
                        </span>
                      )}
                      {report.largeGitDir && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 font-medium">
                          {t('dashboard:hygiene.badges.large', { size: sizeStr })}
                        </span>
                      )}
                      {report.mergedStaleBranches.length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-medium">
                          {t('dashboard:hygiene.badges.merged', {
                            count: report.mergedStaleBranches.length,
                          })}
                        </span>
                      )}
                      {report.goneUpstreamBranches.length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 font-medium">
                          {t('dashboard:hygiene.badges.gone', {
                            count: report.goneUpstreamBranches.length,
                          })}
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono truncate">
                      {report.localPath}
                    </div>

                    {report.error && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{report.error}</span>
                      </div>
                    )}

                    {report.identityMismatch && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300">
                        {t('dashboard:hygiene.localIdentityDetail', {
                          name: report.localUserName || '—',
                          email: report.localUserEmail || '—',
                        })}
                      </div>
                    )}

                    {report.mergedStaleBranches.length > 0 && (
                      <div className="text-[11px] text-gray-600 dark:text-gray-300 flex items-center gap-1 flex-wrap">
                        <GitBranch className="w-3 h-3 text-teal-600 shrink-0" />
                        <span>
                          {t('dashboard:hygiene.mergedList', {
                            branches: report.mergedStaleBranches.join(', '),
                          })}
                        </span>
                      </div>
                    )}

                    {report.goneUpstreamBranches.length > 0 && (
                      <div className="text-[11px] text-orange-700 dark:text-orange-300 flex items-center gap-1 flex-wrap">
                        <GitBranch className="w-3 h-3 shrink-0" />
                        <span>
                          {t('dashboard:hygiene.goneList', {
                            branches: report.goneUpstreamBranches.join(', '),
                          })}
                        </span>
                      </div>
                    )}

                    {/* Before -> After Action Change Comparison */}
                    {repoChanges.length > 0 && (
                      <div className="pt-1 space-y-1">
                        {repoChanges.map((diff) => {
                          if (diff.kind === 'gc') {
                            const saved =
                              diff.beforeBytes > diff.afterBytes
                                ? diff.beforeBytes - diff.afterBytes
                                : 0;
                            const grew = diff.afterBytes > diff.beforeBytes;
                            return (
                              <div
                                key="gc"
                                className="inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] text-emerald-800 dark:text-emerald-200"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="font-semibold">
                                  {t('dashboard:hygiene.changes.gcLabel')}:
                                </span>
                                <span className="font-mono line-through opacity-75">
                                  {formatBytes(diff.beforeBytes)}
                                </span>
                                <ArrowRight className="w-3 h-3 shrink-0" />
                                <span className="font-mono font-bold">
                                  {formatBytes(diff.afterBytes)}
                                </span>
                                <span className="text-emerald-700 dark:text-emerald-300">
                                  {saved > 0
                                    ? t('dashboard:hygiene.changes.gcSaved', {
                                        saved: formatBytes(saved),
                                      })
                                    : grew
                                    ? t('dashboard:hygiene.changes.gcRepacked')
                                    : t('dashboard:hygiene.changes.gcNoChange')}
                                </span>
                              </div>
                            );
                          }

                          if (diff.kind === 'identity') {
                            return (
                              <div
                                key="identity"
                                className="inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] text-emerald-800 dark:text-emerald-200"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="font-semibold">
                                  {t('dashboard:hygiene.changes.identityLabel')}:
                                </span>
                                <span className="font-mono line-through opacity-75">
                                  {diff.beforeIdentity}
                                </span>
                                <ArrowRight className="w-3 h-3 shrink-0" />
                                <span className="font-mono font-bold">{diff.afterIdentity}</span>
                              </div>
                            );
                          }

                          return (
                            <div
                              key={`branches-${diff.scope}`}
                              className="inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] text-emerald-800 dark:text-emerald-200"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="font-semibold">
                                {t(
                                  diff.scope === 'merged'
                                    ? 'dashboard:hygiene.changes.branchesLabel'
                                    : 'dashboard:hygiene.changes.goneBranchesLabel'
                                )}
                                :
                              </span>
                              <span className="font-mono line-through opacity-75">
                                {diff.beforeCount}
                              </span>
                              <ArrowRight className="w-3 h-3 shrink-0" />
                              <span className="font-mono font-bold">{diff.afterCount}</span>
                              {diff.deletedBranches.length > 0 && (
                                <span>
                                  {t('dashboard:hygiene.changes.branchesDeleted', {
                                    branches: diff.deletedBranches.join(', '),
                                  })}
                                </span>
                              )}
                              {diff.failedCount > 0 && (
                                <span className="text-amber-700 dark:text-amber-300">
                                  {t('dashboard:hygiene.changes.branchesSkipped', {
                                    count: diff.failedCount,
                                  })}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Per-repo quick actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {report.identityMismatch && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUnsetIdentity(report)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 disabled:opacity-50"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>{t('dashboard:hygiene.actions.unsetIdentity')}</span>
                      </button>
                    )}

                    {report.mergedStaleBranches.length > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleCleanBranches(report, 'merged')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>
                          {t('dashboard:hygiene.actions.cleanMerged', {
                            count: report.mergedStaleBranches.length,
                          })}
                        </span>
                      </button>
                    )}

                    {report.goneUpstreamBranches.length > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleCleanBranches(report, 'gone')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-200 hover:bg-orange-100 dark:hover:bg-orange-900/60 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>
                          {t('dashboard:hygiene.actions.cleanGone', {
                            count: report.goneUpstreamBranches.length,
                          })}
                        </span>
                      </button>
                    )}

                    {!report.error && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRunGc(report)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50"
                      >
                        <HardDrive className="w-3 h-3" />
                        <span>
                          {busyKey === `gc-${report.projectId}`
                            ? '...'
                            : t('dashboard:hygiene.actions.runGc')}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOpenRepo(report.projectId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{t('dashboard:hygiene.actions.openRepo')}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function KpiMini({
  label,
  value,
  highlight = 'none',
  deltaLabel,
}: {
  label: string;
  value: string;
  highlight?: 'none' | 'amber' | 'rose' | 'teal';
  deltaLabel?: string;
}) {
  const valueClass =
    highlight === 'amber'
      ? 'text-amber-600 dark:text-amber-400'
      : highlight === 'rose'
      ? 'text-rose-600 dark:text-rose-400'
      : highlight === 'teal'
      ? 'text-teal-600 dark:text-teal-400'
      : 'text-gray-900 dark:text-white';

  return (
    <div className="px-3 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800">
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
