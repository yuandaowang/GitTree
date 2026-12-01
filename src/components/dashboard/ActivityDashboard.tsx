import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  GitCommit,
  Flame,
  FolderGit2,
  Clock,
  RefreshCw,
  GitBranch,
  ArrowUpRight,
  Users,
  BarChart3,
  Trophy,
  Calendar,
  X,
} from 'lucide-react';
import type { DailyCommitBucket, Project, ProjectCommitEvent, WorkspaceActivitySummary } from '../../types';
import { tauriApi } from '../../lib/tauri';
import { formatDateTime, formatRelativeTime } from '../../lib/format';
import { useRepoStore } from '../../stores/useRepoStore';

interface ActivityDashboardProps {
  filteredProjects: Project[];
  onOpenProject: (project: Project) => void;
}

const HEATMAP_LEVEL_CLASSES = [
  'bg-gray-100 dark:bg-gray-800/80 border border-gray-200/70 dark:border-gray-700/40',
  'bg-[#9be9a8] dark:bg-[#0e4429] border border-[#9be9a8]/60 dark:border-[#0e4429]',
  'bg-[#40c463] dark:bg-[#006d32] border border-[#40c463]/60 dark:border-[#006d32]',
  'bg-[#30a14e] dark:bg-[#26a641] border border-[#30a14e]/60 dark:border-[#26a641]',
  'bg-[#216e39] dark:bg-[#39d353] border border-[#216e39]/60 dark:border-[#39d353]',
] as const;

function parseLocalDate(dateKey: string): Date | null {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatHourRange(hour: number): string {
  const pad = (h: number) => String(h % 24).padStart(2, '0');
  return `${pad(hour)}:00–${pad(hour + 1)}:00`;
}

function computeLevel(count: number, maxNonZero: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (maxNonZero <= 1) return 4;
  const ratio = count / maxNonZero;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function ActivityDashboard({ filteredProjects, onOpenProject }: ActivityDashboardProps) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const focusProjectCommit = useRepoStore((s) => s.focusProjectCommit);

  const [summary, setSummary] = useState<WorkspaceActivitySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [feedTab, setFeedTab] = useState<'timeline' | 'repos'>('timeline');
  const [hoveredCell, setHoveredCell] = useState<{
    bucket: DailyCommitBucket;
    x: number;
    y: number;
  } | null>(null);

  const projectIdsKey = useMemo(
    () => filteredProjects.map((p) => p.id).join(','),
    [filteredProjects]
  );

  useEffect(() => {
    const ids = filteredProjects.map((p) => p.id);
    if (ids.length === 0) {
      setSummary(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void tauriApi
      .getWorkspaceActivity(ids)
      .then((res) => {
        if (!cancelled) {
          setSummary(res);
          setSelectedDate((prev) =>
            prev && res.dailyCounts.some((d) => d.date === prev && d.count > 0) ? prev : null
          );
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          toast.error(t('dashboard:activity.loadFailed', { error: String(e) }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectIdsKey, t]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of filteredProjects) {
      map.set(p.id, p);
    }
    return map;
  }, [filteredProjects]);

  const workspaceTotals = useMemo(() => {
    let dirty = 0;
    let unpushed = 0;
    for (const p of filteredProjects) {
      if ((p.gitStatus?.uncommittedFiles ?? 0) > 0) dirty += 1;
      if ((p.gitStatus?.unpushedCommits ?? 0) > 0) unpushed += 1;
    }
    return { dirty, unpushed };
  }, [filteredProjects]);

  const heatmapMatrix = useMemo(() => {
    const counts = summary?.dailyCounts ?? [];
    if (counts.length === 0) {
      return {
        weeks: [] as Array<Array<DailyCommitBucket | null>>,
        monthLabels: [] as Array<{ colIndex: number; label: string }>,
        maxCount: 0,
      };
    }

    const firstDate = parseLocalDate(counts[0].date);
    const startDow = firstDate ? firstDate.getDay() : 0; // 0 = Sun ... 6 = Sat
    const padded: Array<DailyCommitBucket | null> = [
      ...Array<null>(startDow).fill(null),
      ...counts,
    ];

    const weeks: Array<Array<DailyCommitBucket | null>> = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7);
      while (col.length < 7) col.push(null);
      weeks.push(col);
    }

    const monthFmt = new Intl.DateTimeFormat(i18n.language || 'en-US', { month: 'short' });
    const monthLabels: Array<{ colIndex: number; label: string }> = [];
    let lastMonthKey = '';
    weeks.forEach((col, colIndex) => {
      const firstValid = col.find((c): c is DailyCommitBucket => c !== null);
      if (!firstValid) return;
      const d = parseLocalDate(firstValid.date);
      if (!d) return;
      const monthKey = `${d.getFullYear()}-${d.getMonth()}`;
      if (monthKey !== lastMonthKey) {
        const prevLabelCol = monthLabels[monthLabels.length - 1]?.colIndex ?? -99;
        if (colIndex - prevLabelCol >= 2) {
          monthLabels.push({ colIndex, label: monthFmt.format(d) });
        }
        lastMonthKey = monthKey;
      }
    });

    const maxCount = counts.reduce((acc, item) => Math.max(acc, item.count), 0);
    return { weeks, monthLabels, maxCount };
  }, [summary?.dailyCounts, i18n.language]);

  const peakHourStats = useMemo(() => {
    const hist = summary?.hourlyHistogram ?? [];
    let bestHour = -1;
    let bestCount = 0;
    hist.forEach((cnt, hour) => {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestHour = hour;
      }
    });
    return { bestHour, bestCount };
  }, [summary?.hourlyHistogram]);

  const filteredTimelineCommits = useMemo(() => {
    const all = summary?.recentCommits ?? [];
    if (!selectedDate) return all.slice(0, 120);
    return all.filter((c) => c.dateKey === selectedDate);
  }, [summary?.recentCommits, selectedDate]);

  const groupedTimeline = useMemo(() => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(yest.getDate()).padStart(2, '0')}`;

    const groups: Array<{ dateKey: string; label: string; items: ProjectCommitEvent[] }> = [];
    const byKey = new Map<string, ProjectCommitEvent[]>();

    for (const item of filteredTimelineCommits) {
      const list = byKey.get(item.dateKey) ?? [];
      list.push(item);
      byKey.set(item.dateKey, list);
    }

    const dayFmt = new Intl.DateTimeFormat(i18n.language || 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    });

    for (const [dateKey, items] of byKey.entries()) {
      const parsedDate = parseLocalDate(dateKey);
      const label =
        dateKey === todayKey
          ? `${t('dashboard:activity.feed.today')} · ${dateKey}`
          : dateKey === yesterdayKey
          ? `${t('dashboard:activity.feed.yesterday')} · ${dateKey}`
          : parsedDate
          ? dayFmt.format(parsedDate)
          : dateKey;
      groups.push({ dateKey, label, items });
    }
    return groups;
  }, [filteredTimelineCommits, i18n.language, t]);

  const activityRepoList = useMemo(() => {
    return [...filteredProjects].sort((a, b) => {
      const aTime = a.lastActivity ? new Date(a.lastActivity).getTime() : 0;
      const bTime = b.lastActivity ? new Date(b.lastActivity).getTime() : 0;
      return bTime - aTime;
    });
  }, [filteredProjects]);

  const topFiveRepos = useMemo(() => (summary?.topProjects ?? []).slice(0, 5), [summary?.topProjects]);
  const using30dRanking = useMemo(
    () => topFiveRepos.some((r) => r.commitCount30d > 0),
    [topFiveRepos]
  );

  const handleOpenCommit = (ev: ProjectCommitEvent) => {
    const project = projectMap.get(ev.projectId);
    if (!project) return;
    focusProjectCommit(project.localPath, ev.commitId);
    onOpenProject(project);
  };

  if (loading && !summary) {
    return (
      <div className="max-w-5xl mx-auto py-20 flex flex-col items-center justify-center text-gray-400 gap-3">
        <RefreshCw className="w-6 h-6 animate-spin text-teal-600" />
        <p className="text-xs">{t('dashboard:activity.loading')}</p>
      </div>
    );
  }

  const maxHourly = Math.max(1, ...(summary?.hourlyHistogram ?? [0]));
  const maxWeekday = Math.max(1, ...(summary?.weekdayHistogram ?? [0]));
  const weekdayNames = t('dashboard:activity.insights.weekdaysShort', {
    returnObjects: true,
  }) as string[];
  const maxTopRepoCommits = Math.max(
    1,
    ...topFiveRepos.map((r) => (using30dRanking ? r.commitCount30d : r.commitCount365d))
  );

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* 1. KPI Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          icon={<GitCommit className="w-4 h-4 text-teal-600 dark:text-teal-400" />}
          label={t('dashboard:activity.kpi.commitsYear')}
          value={String(summary?.totalCommits365d ?? 0)}
          sub={t('dashboard:activity.kpi.commitsSub', {
            week: summary?.totalCommits7d ?? 0,
            month: summary?.totalCommits30d ?? 0,
          })}
        />
        <KpiCard
          icon={<Flame className="w-4 h-4 text-amber-500" />}
          label={t('dashboard:activity.kpi.streak')}
          value={t('dashboard:activity.kpi.streakValue', {
            count: summary?.currentStreakDays ?? 0,
          })}
          sub={t('dashboard:activity.kpi.streakSub', {
            max: summary?.longestStreakDays ?? 0,
          })}
        />
        <KpiCard
          icon={<FolderGit2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
          label={t('dashboard:activity.kpi.activeRepos')}
          value={`${summary?.activeRepos30d ?? 0} / ${summary?.totalRepos ?? filteredProjects.length}`}
          sub={t('dashboard:activity.kpi.activeReposSub', {
            dirty: workspaceTotals.dirty,
            unpushed: workspaceTotals.unpushed,
          })}
        />
        <KpiCard
          icon={<Clock className="w-4 h-4 text-violet-600 dark:text-violet-400" />}
          label={t('dashboard:activity.kpi.peakWindow')}
          value={
            peakHourStats.bestHour >= 0
              ? formatHourRange(peakHourStats.bestHour)
              : t('dashboard:activity.kpi.peakWindowNone')
          }
          sub={t('dashboard:activity.kpi.peakWindowSub', {
            count: peakHourStats.bestCount,
          })}
        />
      </div>

      {/* 2. GitHub-style Contribution Dot-Matrix Heatmap */}
      <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-teal-600" />
              <span>
                {t('dashboard:activity.heatmap.title', {
                  count: summary?.totalCommits365d ?? 0,
                })}
              </span>
              {loading && <RefreshCw className="w-3 h-3 animate-spin text-teal-600" />}
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {t('dashboard:activity.heatmap.subtitle')}
            </p>
          </div>

          {selectedDate && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-medium">
                {t('dashboard:activity.heatmap.selectedDayBadge', {
                  date: selectedDate,
                  count: filteredTimelineCommits.length,
                })}
              </span>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="inline-flex items-center gap-1 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
              >
                <X className="w-3 h-3" />
                <span>{t('dashboard:activity.heatmap.clearDayFilter')}</span>
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-block min-w-max">
            {/* Month Labels */}
            <div className="relative h-4 ml-8 mb-1 text-[10px] text-gray-400 select-none">
              {heatmapMatrix.monthLabels.map((m) => (
                <span
                  key={`${m.colIndex}-${m.label}`}
                  style={{ left: `${m.colIndex * 15}px` }}
                  className="absolute top-0 whitespace-nowrap"
                >
                  {m.label}
                </span>
              ))}
            </div>

            {/* Matrix Body: Weekday Labels + 53-week columns */}
            <div className="flex items-start gap-1.5">
              <div className="w-7 grid grid-rows-7 gap-[3px] text-[10px] text-gray-400 select-none text-right pr-0.5">
                <span className="h-[12px]" />
                <span className="h-[12px] leading-[12px]">
                  {t('dashboard:activity.heatmap.weekdays.mon')}
                </span>
                <span className="h-[12px]" />
                <span className="h-[12px] leading-[12px]">
                  {t('dashboard:activity.heatmap.weekdays.wed')}
                </span>
                <span className="h-[12px]" />
                <span className="h-[12px] leading-[12px]">
                  {t('dashboard:activity.heatmap.weekdays.fri')}
                </span>
                <span className="h-[12px]" />
              </div>

              <div className="flex gap-[3px]">
                {heatmapMatrix.weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                    {week.map((cell, dIdx) => {
                      if (!cell) {
                        return <div key={`empty-${dIdx}`} className="w-[12px] h-[12px]" />;
                      }
                      const level = computeLevel(cell.count, heatmapMatrix.maxCount);
                      const isSelectedDay = selectedDate === cell.date;
                      return (
                        <button
                          key={cell.date}
                          type="button"
                          onClick={() => {
                            setSelectedDate((prev) => (prev === cell.date ? null : cell.date));
                            setFeedTab('timeline');
                          }}
                          onMouseEnter={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredCell({
                              bucket: cell,
                              x: rect.left + rect.width / 2,
                              y: rect.top,
                            });
                          }}
                          onMouseLeave={() => setHoveredCell(null)}
                          className={`w-[12px] h-[12px] rounded-[2px] transition-transform hover:scale-125 focus:outline-none ${
                            HEATMAP_LEVEL_CLASSES[level]
                          } ${
                            isSelectedDay
                              ? 'ring-2 ring-teal-600 dark:ring-teal-300 ring-offset-1 dark:ring-offset-gray-900 scale-110'
                              : ''
                          }`}
                          aria-label={
                            cell.count > 0
                              ? t('dashboard:activity.heatmap.cellTooltip', {
                                  date: cell.date,
                                  count: cell.count,
                                  repos: cell.repoCount,
                                })
                              : t('dashboard:activity.heatmap.cellEmptyTooltip', {
                                  date: cell.date,
                                })
                          }
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Legend Row */}
        <div className="flex items-center justify-between text-[11px] text-gray-400 pt-1">
          <div className="flex items-center gap-2">
            {summary && summary.topAuthors.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3 h-3" />
                <span>{t('dashboard:activity.insights.contributorsTitle')}:</span>
                <span className="text-gray-600 dark:text-gray-300 font-medium">
                  {summary.topAuthors
                    .slice(0, 3)
                    .map((a) => `${a.name} (${a.commitCount})`)
                    .join(' · ')}
                </span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span>{t('dashboard:activity.heatmap.legendLess')}</span>
            {HEATMAP_LEVEL_CLASSES.map((cls, idx) => (
              <span key={idx} className={`w-[11px] h-[11px] rounded-[2px] inline-block ${cls}`} />
            ))}
            <span>{t('dashboard:activity.heatmap.legendMore')}</span>
          </div>
        </div>
      </section>

      {/* 3. Dual Insights Row: Top Active Repositories + 24h & Weekday Rhythm */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Top Repositories */}
        <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-4 shadow-2xs space-y-3">
          <h3 className="text-xs font-bold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-amber-500" />
            <span>
              {t(
                using30dRanking
                  ? 'dashboard:activity.insights.topReposTitle'
                  : 'dashboard:activity.insights.topReposYearlyTitle'
              )}
            </span>
          </h3>

          {!summary || topFiveRepos.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">
              {t('dashboard:activity.insights.topReposEmpty')}
            </div>
          ) : (
            <div className="space-y-2">
              {topFiveRepos.map((repo) => {
                const primaryCount = using30dRanking ? repo.commitCount30d : repo.commitCount365d;
                const pct =
                  primaryCount > 0
                    ? Math.max(4, Math.round((primaryCount / maxTopRepoCommits) * 100))
                    : 0;
                const proj = projectMap.get(repo.projectId);
                return (
                  <button
                    key={repo.projectId}
                    type="button"
                    onClick={() => proj && onOpenProject(proj)}
                    className="w-full text-left group p-1.5 -mx-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/60 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-gray-800 dark:text-gray-200 truncate group-hover:text-teal-600 dark:group-hover:text-teal-400">
                          {repo.projectName}
                        </span>
                        {repo.branch && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 truncate max-w-[110px]">
                            {repo.branch}
                          </span>
                        )}
                        {repo.uncommittedFiles > 0 && (
                          <span className="text-[10px] font-mono px-1 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300">
                            {repo.uncommittedFiles}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-gray-500">
                        <span className="font-semibold text-gray-700 dark:text-gray-300">
                          {t('dashboard:activity.insights.commitsBadge', {
                            count: primaryCount,
                          })}
                        </span>
                        {using30dRanking && (
                          <span className="text-[10px] text-gray-400">
                            {t('dashboard:activity.insights.yearlyCount', {
                              count: repo.commitCount365d,
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Coding Rhythm (24h + Weekday Histograms) */}
        <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-4 shadow-2xs space-y-4">
          <h3 className="text-xs font-bold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>{t('dashboard:activity.insights.rhythmTitle')}</span>
          </h3>

          {/* 24-Hour Bars */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-gray-500 flex items-center justify-between">
              <span>{t('dashboard:activity.insights.hourlyLabel')}</span>
              {peakHourStats.bestHour >= 0 && (
                <span className="font-mono text-[10px] text-teal-600 dark:text-teal-400 font-semibold">
                  {formatHourRange(peakHourStats.bestHour)}
                </span>
              )}
            </div>
            <div className="h-16 flex items-end gap-[3px] pt-1">
              {(summary?.hourlyHistogram ?? Array<number>(24).fill(0)).map((cnt, hr) => {
                const hPct = cnt > 0 ? Math.max(10, Math.round((cnt / maxHourly) * 100)) : 4;
                const isPeak = hr === peakHourStats.bestHour && cnt > 0;
                return (
                  <div
                    key={hr}
                    title={`${formatHourRange(hr)}: ${cnt}`}
                    className="flex-1 flex flex-col items-center justify-end h-full group"
                  >
                    <div
                      style={{ height: `${hPct}%` }}
                      className={`w-full rounded-t-xs transition-all ${
                        cnt === 0
                          ? 'bg-gray-100 dark:bg-gray-800'
                          : isPeak
                          ? 'bg-teal-500 dark:bg-teal-400'
                          : 'bg-teal-500/45 dark:bg-teal-500/50 group-hover:bg-teal-500'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[9px] font-mono text-gray-400">
              <span>00</span>
              <span>06</span>
              <span>12</span>
              <span>18</span>
              <span>23</span>
            </div>
          </div>

          {/* Weekday Bars */}
          <div className="space-y-1.5 pt-1 border-t border-gray-100 dark:border-gray-800">
            <div className="text-[11px] text-gray-500">
              {t('dashboard:activity.insights.weekdayLabel')}
            </div>
            <div className="grid grid-cols-7 gap-2 items-end">
              {(summary?.weekdayHistogram ?? Array<number>(7).fill(0)).map((cnt, idx) => {
                const pct = cnt > 0 ? Math.max(10, Math.round((cnt / maxWeekday) * 100)) : 0;
                return (
                  <div key={idx} className="space-y-1 text-center">
                    <div className="h-7 bg-gray-100 dark:bg-gray-800/80 rounded-sm flex items-end overflow-hidden">
                      <div
                        style={{ height: `${pct}%` }}
                        className="w-full bg-blue-500/75 dark:bg-blue-400/75 rounded-t-xs transition-all"
                      />
                    </div>
                    <div className="text-[10px] text-gray-500 flex items-center justify-center gap-0.5">
                      <span>{Array.isArray(weekdayNames) ? weekdayNames[idx] : idx}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* 4. Tabbed Feed: Global Commit Timeline | Repositories Status */}
      <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-0.5 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setFeedTab('timeline')}
              className={`px-3 py-1 rounded-md font-medium transition-colors ${
                feedTab === 'timeline'
                  ? 'bg-white dark:bg-gray-700 text-teal-700 dark:text-teal-300 shadow-2xs'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
            >
              {t('dashboard:activity.feed.tabTimeline')}
            </button>
            <button
              type="button"
              onClick={() => setFeedTab('repos')}
              className={`px-3 py-1 rounded-md font-medium transition-colors ${
                feedTab === 'repos'
                  ? 'bg-white dark:bg-gray-700 text-teal-700 dark:text-teal-300 shadow-2xs'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
            >
              {t('dashboard:activity.feed.tabRepositories', {
                count: activityRepoList.length,
              })}
            </button>
          </div>

          {selectedDate && feedTab === 'timeline' && (
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              className="text-[11px] text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium inline-flex items-center gap-1"
            >
              <X className="w-3 h-3" />
              <span>{t('dashboard:activity.heatmap.clearDayFilter')}</span>
            </button>
          )}
        </div>

        {feedTab === 'timeline' ? (
          <div className="p-4 space-y-4">
            {groupedTimeline.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-400">
                {selectedDate
                  ? t('dashboard:activity.feed.emptyDayTimeline', { date: selectedDate })
                  : t('dashboard:activity.feed.emptyTimeline')}
              </div>
            ) : (
              groupedTimeline.map((group) => (
                <div key={group.dateKey} className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-2 pb-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
                    <span>{group.label}</span>
                  </div>
                  <div className="ml-0.5 pl-3 border-l border-gray-200 dark:border-gray-800 space-y-1">
                    {group.items.map((ev) => (
                      <button
                        key={`${ev.projectId}-${ev.commitId}`}
                        type="button"
                        onClick={() => handleOpenCommit(ev)}
                        title={t('dashboard:activity.feed.openCommitTooltip')}
                        className="w-full text-left flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/70 transition-colors group"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70 text-[10px] font-bold shrink-0 max-w-[140px] truncate">
                            {ev.projectName}
                          </span>
                          {ev.branch && (
                            <span
                              className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 shrink-0 max-w-[130px] truncate"
                              title={t('dashboard:activity.feed.currentBranchTooltip', {
                                branch: ev.branch,
                              })}
                            >
                              <GitBranch className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">HEAD · {ev.branch}</span>
                            </span>
                          )}
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-teal-600 dark:text-teal-400 font-bold shrink-0">
                            {ev.shortId}
                          </span>
                          <span className="text-xs text-gray-800 dark:text-gray-200 truncate group-hover:text-teal-700 dark:group-hover:text-teal-300">
                            {ev.summary}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-gray-400">
                          <span className="hidden md:inline truncate max-w-[100px]">
                            {ev.authorName}
                          </span>
                          <span className="font-mono text-[10px]">
                            {formatRelativeTime(ev.timestamp)}
                          </span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-gray-300 group-hover:text-teal-600" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-800">
            {activityRepoList.map((p) => {
              const dirty = p.gitStatus?.uncommittedFiles ?? 0;
              const ahead = p.gitStatus?.unpushedCommits ?? 0;
              return (
                <div
                  key={p.id}
                  onClick={() => onOpenProject(p)}
                  className="flex items-center justify-between px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800/60 cursor-pointer transition-colors"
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
        )}
      </section>

      {/* Floating Heatmap Cell Tooltip */}
      {hoveredCell && (
        <div
          style={{
            left: hoveredCell.x,
            top: hoveredCell.y - 8,
          }}
          className="fixed -translate-x-1/2 -translate-y-full z-50 pointer-events-none px-2.5 py-1 rounded-md bg-gray-900 text-white text-[11px] font-medium shadow-lg whitespace-nowrap"
        >
          {hoveredCell.bucket.count > 0
            ? t('dashboard:activity.heatmap.cellTooltip', {
                date: hoveredCell.bucket.date,
                count: hoveredCell.bucket.count,
                repos: hoveredCell.bucket.repoCount,
              })
            : t('dashboard:activity.heatmap.cellEmptyTooltip', {
                date: hoveredCell.bucket.date,
              })}
        </div>
      )}
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-3.5 shadow-2xs space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
        <span className="truncate font-medium">{label}</span>
        {icon}
      </div>
      <div className="text-lg font-extrabold text-gray-900 dark:text-gray-100 font-mono tracking-tight">
        {value}
      </div>
      <div className="text-[11px] text-gray-400 truncate">{sub}</div>
    </div>
  );
}
