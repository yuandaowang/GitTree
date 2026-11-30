import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  BarChart3,
  RefreshCw,
  Folder,
  FileCode2,
  Users,
  GitBranch,
  AlertTriangle,
  Trash2,
  ChevronRight,
  Clock,
  Network,
} from 'lucide-react';
import { useRepoStore } from '../../stores/useRepoStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { tauriApi } from '../../lib/tauri';
import { computeSquarifiedTreemap, type TreemapInput } from '../../lib/treemap';
import { formatRelativeTime } from '../../lib/format';
import { FileHistoryModal } from './dialogs/FileHistoryModal';
import type {
  BranchDivergenceInfo,
  CodeAgeBucket,
  DirectoryOwnershipStat,
  InsightFileNode,
  RepoInsightsSummary,
  TemporalCouplingEdge,
} from '../../types';

interface TreemapTileData {
  kind: 'folder' | 'file';
  name: string;
  fullPath: string;
  sizeBytes: number;
  touchCount: number;
  fileCount: number;
  primaryAuthor: string | null;
}

const AUTHOR_PALETTE = [
  '#0d9488',
  '#2563eb',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#64748b',
];

const AGE_COLORS: Record<string, string> = {
  week: '#10b981',
  month: '#0d9488',
  quarter: '#f59e0b',
  older: '#94a3b8',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function heatFillStyle(touchCount: number, maxTouches: number): {
  bgClass: string;
  textClass: string;
} {
  if (touchCount <= 0 || maxTouches <= 0) {
    return {
      bgClass: 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/70',
      textClass: 'text-slate-700 dark:text-slate-200',
    };
  }
  const ratio = touchCount / maxTouches;
  if (ratio >= 0.7) {
    return {
      bgClass: 'bg-rose-500/85 dark:bg-rose-600/80 border-rose-600/60 dark:border-rose-400/50',
      textClass: 'text-white',
    };
  }
  if (ratio >= 0.4) {
    return {
      bgClass: 'bg-amber-400/85 dark:bg-amber-600/80 border-amber-500/60 dark:border-amber-400/50',
      textClass: 'text-amber-950 dark:text-white',
    };
  }
  if (ratio >= 0.15) {
    return {
      bgClass: 'bg-teal-400/70 dark:bg-teal-700/75 border-teal-500/50 dark:border-teal-500/50',
      textClass: 'text-teal-950 dark:text-white',
    };
  }
  return {
    bgClass: 'bg-teal-100/90 dark:bg-teal-950/70 border-teal-300/70 dark:border-teal-800',
    textClass: 'text-teal-900 dark:text-teal-100',
  };
}

export function InsightsView() {
  const { t } = useTranslation('repo');
  const { currentRepoPath, deleteBranch } = useRepoStore(
    useShallow((s) => ({
      currentRepoPath: s.currentRepoPath,
      deleteBranch: s.deleteBranch,
    }))
  );

  const [summary, setSummary] = useState<RepoInsightsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'treemap' | 'ownership' | 'branches' | 'coupling'>(
    'treemap'
  );
  const [prefix, setPrefix] = useState('');
  const [historyFilePath, setHistoryFilePath] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    if (!currentRepoPath) return;
    setLoading(true);
    try {
      const res = await tauriApi.getRepoInsights(currentRepoPath, 90, 1000);
      setSummary(res);
      setPrefix('');
    } catch (e: unknown) {
      toast.error(t('toast.insightsLoadFailed', { error: String(e) }));
    } finally {
      setLoading(false);
    }
  }, [currentRepoPath, t]);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  const singleOwnerCount = useMemo(
    () => (summary?.directoryOwnership ?? []).filter((d) => d.isSingleOwnerRisk).length,
    [summary]
  );

  if (loading && !summary) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <RefreshCw className="w-5 h-5 animate-spin text-teal-600" />
        <span className="text-xs">{t('insights.loading')}</span>
      </div>
    );
  }

  if (!summary || summary.analyzedCommits === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <BarChart3 className="w-8 h-8 opacity-40" />
        <p className="text-xs">{t('insights.empty')}</p>
      </div>
    );
  }

  const handleDeleteMergedBranch = async (branchName: string) => {
    const ok = await confirmDialog({
      title: t('insights.branches.deleteMergedBtn'),
      message: t('insights.branches.confirmDeleteMerged', { name: branchName }),
      danger: true,
    });
    if (!ok) return;
    const res = await deleteBranch(branchName, false);
    if (res.ok) {
      void loadInsights();
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-900 min-w-0">
      {/* Top Bar */}
      <div className="px-4 py-2.5 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-gray-200/70 dark:bg-gray-800 p-0.5 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('treemap')}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${
              activeTab === 'treemap'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('insights.tabs.treemap')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ownership')}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${
              activeTab === 'ownership'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('insights.tabs.ownership')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('branches')}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${
              activeTab === 'branches'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('insights.tabs.branches')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('coupling')}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${
              activeTab === 'coupling'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('insights.tabs.coupling')}
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-gray-500">
          <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 font-mono">
            {t('insights.windowBadge', {
              days: summary.windowDays,
              commits: summary.maxCommits,
            })}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadInsights()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-teal-500 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-teal-600' : ''}`} />
            <span>{t('insights.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-800 grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
        <KpiCard
          label={t('insights.kpi.analyzedCommits')}
          value={String(summary.analyzedCommits)}
        />
        <KpiCard label={t('insights.kpi.trackedFiles')} value={String(summary.totalFiles)} />
        <KpiCard label={t('insights.kpi.repoSize')} value={formatBytes(summary.totalBytes)} />
        <KpiCard
          label={t('insights.kpi.singleOwnerDirs')}
          value={String(singleOwnerCount)}
          warn={singleOwnerCount > 0}
        />
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 min-h-0 flex flex-col">
        {activeTab === 'treemap' && (
          <HotspotTreemapPanel
            files={summary.files}
            prefix={prefix}
            onChangePrefix={setPrefix}
            onOpenFileHistory={(path) => setHistoryFilePath(path)}
          />
        )}
        {activeTab === 'ownership' && (
          <OwnershipAndAgePanel
            directories={summary.directoryOwnership}
            ageBuckets={summary.codeAgeBuckets}
          />
        )}
        {activeTab === 'branches' && (
          <BranchRadarPanel
            baseBranch={summary.baseBranch}
            branches={summary.branchDivergence}
            onDeleteMerged={(name) => void handleDeleteMergedBranch(name)}
          />
        )}
        {activeTab === 'coupling' && (
          <TemporalCouplingPanel
            edges={summary.couplingPairs ?? []}
            onOpenFileHistory={(path) => setHistoryFilePath(path)}
          />
        )}
      </div>

      {historyFilePath && (
        <FileHistoryModal
          repoPath={currentRepoPath}
          filePath={historyFilePath}
          onClose={() => setHistoryFilePath(null)}
        />
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-950/50 border border-gray-200 dark:border-gray-800">
      <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">{label}</div>
      <div
        className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
          warn ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-white'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

const HotspotTreemapPanel = React.memo(function HotspotTreemapPanel({
  files,
  prefix,
  onChangePrefix,
  onOpenFileHistory,
}: {
  files: InsightFileNode[];
  prefix: string;
  onChangePrefix: (next: string) => void;
  onOpenFileHistory: (path: string) => void;
}) {
  const { t } = useTranslation('repo');
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 760, height: 420 });
  const [hovered, setHovered] = useState<TreemapTileData | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setSize({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { tiles, maxTouches } = useMemo(() => {
    const grouped = new Map<string, TreemapTileData>();

    for (const f of files) {
      if (prefix && !f.path.startsWith(prefix)) continue;
      const rel = prefix ? f.path.slice(prefix.length) : f.path;
      const slashIdx = rel.indexOf('/');
      if (slashIdx === -1) {
        grouped.set(`file:${f.path}`, {
          kind: 'file',
          name: rel,
          fullPath: f.path,
          sizeBytes: Math.max(f.sizeBytes, 1),
          touchCount: f.touchCount,
          fileCount: 1,
          primaryAuthor: f.primaryAuthor,
        });
      } else {
        const dirName = rel.slice(0, slashIdx);
        const dirKey = `dir:${prefix}${dirName}/`;
        const existing = grouped.get(dirKey);
        if (existing) {
          existing.sizeBytes += Math.max(f.sizeBytes, 1);
          existing.touchCount += f.touchCount;
          existing.fileCount += 1;
        } else {
          grouped.set(dirKey, {
            kind: 'folder',
            name: dirName,
            fullPath: `${prefix}${dirName}/`,
            sizeBytes: Math.max(f.sizeBytes, 1),
            touchCount: f.touchCount,
            fileCount: 1,
            primaryAuthor: null,
          });
        }
      }
    }

    const list = Array.from(grouped.values());
    const maxT = list.reduce((m, item) => Math.max(m, item.touchCount), 0);
    return { tiles: list, maxTouches: maxT };
  }, [files, prefix]);

  const rects = useMemo(() => {
    const inputs: TreemapInput<TreemapTileData>[] = tiles.map((tile) => ({
      id: `${tile.kind}:${tile.fullPath}`,
      value: Math.max(tile.sizeBytes, 100),
      data: tile,
    }));
    return computeSquarifiedTreemap(inputs, size.width, size.height).slice(0, 140);
  }, [tiles, size.width, size.height]);

  const crumbs = useMemo(
    () => prefix.split('/').filter(Boolean),
    [prefix]
  );

  return (
    <div className="flex-1 flex flex-col gap-3 min-h-[460px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-gray-900 dark:text-white">
            {t('insights.treemap.title')}
          </h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {t('insights.treemap.subtitle')}
          </p>
        </div>

        {/* Heat Legend */}
        <div className="flex items-center gap-2 text-[10px] text-gray-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-200 dark:bg-slate-700" />
            {t('insights.treemap.legendCold')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-teal-400" />
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" />
            {t('insights.treemap.legendWarm')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
            {t('insights.treemap.legendHot')}
          </span>
        </div>
      </div>

      {/* Breadcrumbs + Hover Inspector */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-gray-950/50 border border-gray-200 dark:border-gray-800 text-xs">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => onChangePrefix('')}
            className={`px-1.5 py-0.5 rounded font-medium ${
              prefix === ''
                ? 'text-teal-700 dark:text-teal-300 font-bold'
                : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            {t('insights.treemap.rootCrumb')}
          </button>
          {crumbs.map((seg, idx) => {
            const targetPrefix = `${crumbs.slice(0, idx + 1).join('/')}/`;
            const isLast = idx === crumbs.length - 1;
            return (
              <React.Fragment key={targetPrefix}>
                <ChevronRight className="w-3 h-3 text-gray-400" />
                <button
                  type="button"
                  onClick={() => onChangePrefix(targetPrefix)}
                  className={`px-1.5 py-0.5 rounded font-mono ${
                    isLast
                      ? 'text-teal-700 dark:text-teal-300 font-bold'
                      : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <div className="text-[11px] text-gray-600 dark:text-gray-300 truncate max-w-md font-mono">
          {hovered ? (
            <span>
              {hovered.fullPath} ·{' '}
              {hovered.kind === 'folder'
                ? t('insights.treemap.folderTouches', {
                    touches: hovered.touchCount,
                    files: hovered.fileCount,
                  })
                : t('insights.treemap.fileTouches', {
                    touches: hovered.touchCount,
                    size: formatBytes(hovered.sizeBytes),
                  })}
              {hovered.primaryAuthor
                ? ` · ${t('insights.treemap.primaryAuthor', { author: hovered.primaryAuthor })}`
                : ''}
            </span>
          ) : (
            <span className="font-sans text-gray-400">—</span>
          )}
        </div>
      </div>

      {/* Treemap Canvas */}
      <div
        ref={boxRef}
        className="flex-1 min-h-[360px] relative rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-950 overflow-hidden"
      >
        {rects.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-gray-400">
            {t('insights.treemap.emptyDir')}
          </div>
        ) : (
          rects.map((rect) => {
            const tile = rect.data;
            const style = heatFillStyle(tile.touchCount, maxTouches);
            const showLabel = rect.width >= 56 && rect.height >= 26;
            const showSub = rect.width >= 88 && rect.height >= 44;

            return (
              <button
                key={rect.id}
                type="button"
                onMouseEnter={() => setHovered(tile)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => {
                  if (tile.kind === 'folder') {
                    onChangePrefix(tile.fullPath);
                  } else {
                    onOpenFileHistory(tile.fullPath);
                  }
                }}
                style={{
                  left: rect.x,
                  top: rect.y,
                  width: Math.max(0, rect.width - 2),
                  height: Math.max(0, rect.height - 2),
                }}
                className={`absolute m-[1px] rounded-md border p-1.5 text-left overflow-hidden transition-transform hover:z-10 hover:ring-2 hover:ring-teal-500 flex flex-col justify-between ${style.bgClass} ${style.textClass}`}
                title={`${tile.fullPath} (${tile.touchCount} touches, ${formatBytes(tile.sizeBytes)})`}
              >
                {showLabel && (
                  <div className="flex items-center gap-1 min-w-0">
                    {tile.kind === 'folder' ? (
                      <Folder className="w-3 h-3 shrink-0 opacity-80" />
                    ) : (
                      <FileCode2 className="w-3 h-3 shrink-0 opacity-80" />
                    )}
                    <span className="text-[11px] font-semibold truncate">{tile.name}</span>
                  </div>
                )}
                {showSub && (
                  <div className="text-[10px] opacity-80 font-mono truncate">
                    {tile.touchCount}× · {formatBytes(tile.sizeBytes)}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
});

const OwnershipAndAgePanel = React.memo(function OwnershipAndAgePanel({
  directories,
  ageBuckets,
}: {
  directories: DirectoryOwnershipStat[];
  ageBuckets: CodeAgeBucket[];
}) {
  const { t } = useTranslation('repo');
  const totalAgeFiles = useMemo(
    () => ageBuckets.reduce((acc, b) => acc + b.fileCount, 0),
    [ageBuckets]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Left 2 cols: Directory Ownership & Bus Factor */}
      <div className="lg:col-span-2 space-y-3">
        <div>
          <h3 className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-teal-600" />
            <span>{t('insights.ownership.dirsTitle')}</span>
          </h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {t('insights.ownership.dirsSubtitle')}
          </p>
        </div>

        <div className="space-y-2.5">
          {directories.slice(0, 14).map((dir) => (
            <div
              key={dir.directory}
              className="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/40 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Folder className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                  <span className="text-xs font-bold font-mono text-gray-900 dark:text-white truncate">
                    {dir.directory}
                  </span>
                  <span className="text-[10px] text-gray-500 font-mono">
                    {t('insights.ownership.filesAndTouches', {
                      files: dir.fileCount,
                      touches: dir.totalTouches,
                    })}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-200/80 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-mono">
                    {t('insights.ownership.busFactor', { count: dir.busFactor })}
                  </span>
                  {dir.isSingleOwnerRisk && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {t('insights.ownership.singleOwnerBadge')}
                    </span>
                  )}
                </div>
              </div>

              {dir.totalTouches === 0 ? (
                <div className="text-[11px] text-gray-400">{t('insights.ownership.noTouches')}</div>
              ) : (
                <>
                  {/* Custom SVG Stacked Ownership Bar */}
                  <svg
                    width="100%"
                    height={10}
                    viewBox="0 0 400 10"
                    preserveAspectRatio="none"
                    className="rounded-full overflow-hidden bg-gray-200 dark:bg-gray-800"
                  >
                    {(() => {
                      let cursorX = 0;
                      const totalShown = dir.topAuthors.reduce((s, a) => s + a.touches, 0);
                      return dir.topAuthors.map((author, idx) => {
                        const w =
                          dir.totalTouches > 0 ? (author.touches / dir.totalTouches) * 400 : 0;
                        const x = cursorX;
                        cursorX += w;
                        return (
                          <rect
                            key={author.name}
                            x={x}
                            y={0}
                            width={Math.max(w, 1)}
                            height={10}
                            fill={AUTHOR_PALETTE[idx % AUTHOR_PALETTE.length]}
                          >
                            <title>{`${author.name}: ${author.sharePct}% (${author.touches})`}</title>
                          </rect>
                        );
                      }).concat(
                        totalShown < dir.totalTouches
                          ? [
                              <rect
                                key="other"
                                x={cursorX}
                                y={0}
                                width={Math.max(0, 400 - cursorX)}
                                height={10}
                                fill="#94a3b8"
                              />,
                            ]
                          : []
                      );
                    })()}
                  </svg>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-gray-600 dark:text-gray-400">
                    {dir.topAuthors.map((author, idx) => (
                      <span key={author.name} className="inline-flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: AUTHOR_PALETTE[idx % AUTHOR_PALETTE.length] }}
                        />
                        <span className="font-medium text-gray-700 dark:text-gray-300">
                          {author.name}
                        </span>
                        <span className="font-mono">{author.sharePct}%</span>
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Right col: Code Age Distribution */}
      <div className="space-y-3">
        <div>
          <h3 className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-teal-600" />
            <span>{t('insights.ownership.ageTitle')}</span>
          </h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {t('insights.ownership.ageSubtitle')}
          </p>
        </div>

        <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/40 space-y-4">
          {/* Custom SVG Donut / Ring Summary */}
          <div className="flex items-center justify-center py-2">
            <svg width={148} height={148} viewBox="0 0 148 148">
              <circle
                cx={74}
                cy={74}
                r={54}
                fill="none"
                stroke="currentColor"
                strokeWidth={18}
                className="text-gray-200 dark:text-gray-800"
              />
              {(() => {
                const circumference = 2 * Math.PI * 54;
                let offset = 0;
                return ageBuckets.map((bucket) => {
                  const pct = totalAgeFiles > 0 ? bucket.fileCount / totalAgeFiles : 0;
                  const segLen = pct * circumference;
                  const dashOffset = -offset;
                  offset += segLen;
                  if (segLen <= 0) return null;
                  return (
                    <circle
                      key={bucket.key}
                      cx={74}
                      cy={74}
                      r={54}
                      fill="none"
                      stroke={AGE_COLORS[bucket.key] ?? '#94a3b8'}
                      strokeWidth={18}
                      strokeDasharray={`${segLen} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 74 74)"
                    />
                  );
                });
              })()}
              <text
                x={74}
                y={72}
                textAnchor="middle"
                className="fill-gray-900 dark:fill-white text-sm font-bold font-mono"
              >
                {totalAgeFiles}
              </text>
              <text
                x={74}
                y={88}
                textAnchor="middle"
                className="fill-gray-400 text-[10px]"
              >
                files
              </text>
            </svg>
          </div>

          <div className="space-y-2">
            {ageBuckets.map((bucket) => {
              const pct =
                totalAgeFiles > 0 ? Math.round((bucket.fileCount / totalAgeFiles) * 100) : 0;
              return (
                <div key={bucket.key} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-gray-700 dark:text-gray-300">
                      <span
                        className="w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: AGE_COLORS[bucket.key] ?? '#94a3b8' }}
                      />
                      {t(`insights.ownership.ageBuckets.${bucket.key as 'week' | 'month' | 'quarter' | 'older'}`)}
                    </span>
                    <span className="font-mono text-gray-500">
                      {bucket.fileCount} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-200 dark:bg-gray-800 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: AGE_COLORS[bucket.key] ?? '#94a3b8',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});

const BranchRadarPanel = React.memo(function BranchRadarPanel({
  baseBranch,
  branches,
  onDeleteMerged,
}: {
  baseBranch: string | null;
  branches: BranchDivergenceInfo[];
  onDeleteMerged: (name: string) => void;
}) {
  const { t } = useTranslation('repo');
  const maxSpan = useMemo(
    () =>
      branches.reduce(
        (max, b) => Math.max(max, b.ahead, b.behind),
        1
      ),
    [branches]
  );

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
          <GitBranch className="w-3.5 h-3.5 text-teal-600" />
          <span>{t('insights.branches.title')}</span>
        </h3>
        <p className="text-[11px] text-gray-500 dark:text-gray-400">
          {t('insights.branches.subtitle', { base: baseBranch ?? 'HEAD' })}
        </p>
      </div>

      <div className="space-y-2">
        {branches.map((b) => {
          const behindW = Math.round((b.behind / maxSpan) * 100);
          const aheadW = Math.round((b.ahead / maxSpan) * 100);

          return (
            <div
              key={b.name}
              className="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/40 grid grid-cols-1 md:grid-cols-[240px_1fr_auto] items-center gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold font-mono text-gray-900 dark:text-white truncate">
                    {b.name}
                  </span>
                  {b.isBase && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold">
                      {t('insights.branches.baseBadge')}
                    </span>
                  )}
                  {b.isCurrent && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-teal-600 text-white font-semibold">
                      {t('insights.branches.currentBadge')}
                    </span>
                  )}
                  {b.isMerged && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold">
                      {t('insights.branches.mergedBadge')}
                    </span>
                  )}
                  {b.overlapFilesCount > 0 && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-semibold">
                      {t('insights.branches.overlapBadge', { count: b.overlapFilesCount })}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                  {b.lastCommitSummary} · {formatRelativeTime(new Date(b.lastCommitTs * 1000).toISOString())}
                </div>
              </div>

              {/* Dual-Axis Divergence Bar (Behind left | Ahead right) */}
              <div className="flex items-center gap-2">
                <span className="w-10 text-right text-[10px] font-mono text-amber-600 dark:text-amber-400">
                  -{b.behind}
                </span>
                <svg width="100%" height={14} viewBox="0 0 200 14" className="flex-1">
                  <rect
                    x={0}
                    y={3}
                    width={200}
                    height={8}
                    rx={4}
                    className="fill-gray-200 dark:fill-gray-800"
                  />
                  {b.behind > 0 && (
                    <rect
                      x={100 - behindW}
                      y={3}
                      width={behindW}
                      height={8}
                      rx={3}
                      fill="#f59e0b"
                    />
                  )}
                  {b.ahead > 0 && (
                    <rect
                      x={100}
                      y={3}
                      width={aheadW}
                      height={8}
                      rx={3}
                      fill="#0d9488"
                    />
                  )}
                  <line
                    x1={100}
                    y1={1}
                    x2={100}
                    y2={13}
                    stroke="currentColor"
                    strokeWidth={1.5}
                    className="text-gray-500"
                  />
                </svg>
                <span className="w-10 text-left text-[10px] font-mono text-teal-600 dark:text-teal-400">
                  +{b.ahead}
                </span>
              </div>

              <div className="flex items-center justify-end shrink-0">
                {b.isMerged && !b.isCurrent && !b.isBase && (
                  <button
                    type="button"
                    onClick={() => onDeleteMerged(b.name)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{t('insights.branches.deleteMergedBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

function shortBasename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function couplingColor(pct: number): string {
  if (pct >= 70) return '#e11d48';
  if (pct >= 40) return '#d97706';
  return '#0d9488';
}

const TemporalCouplingPanel = React.memo(function TemporalCouplingPanel({
  edges,
  onOpenFileHistory,
}: {
  edges: TemporalCouplingEdge[];
  onOpenFileHistory: (path: string) => void;
}) {
  const { t } = useTranslation('repo');
  const [hoveredFile, setHoveredFile] = useState<string | null>(null);
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null);

  const graphData = useMemo(() => {
    const topEdges = edges.slice(0, 18);
    const nodeNames: string[] = [];
    const seen = new Set<string>();
    for (const e of topEdges) {
      if (!seen.has(e.fileA)) {
        seen.add(e.fileA);
        nodeNames.push(e.fileA);
      }
      if (!seen.has(e.fileB)) {
        seen.add(e.fileB);
        nodeNames.push(e.fileB);
      }
    }

    const cx = 230;
    const cy = 200;
    const radius = 142;
    const positions = new Map<string, { x: number; y: number; angle: number }>();
    nodeNames.forEach((name, idx) => {
      const angle = (idx / Math.max(nodeNames.length, 1)) * Math.PI * 2 - Math.PI / 2;
      positions.set(name, {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        angle,
      });
    });

    const maxCo = topEdges.reduce((m, e) => Math.max(m, e.coChanges), 1);
    return { topEdges, nodeNames, positions, cx, cy, maxCo };
  }, [edges]);

  if (edges.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 py-16">
        <Network className="w-8 h-8 opacity-40" />
        <p className="text-xs">{t('insights.coupling.empty')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
            <Network className="w-3.5 h-3.5 text-teal-600" />
            <span>{t('insights.coupling.title')}</span>
          </h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {t('insights.coupling.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-gray-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-1 rounded bg-[#0d9488]" />
            {t('insights.coupling.legendLow')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-1 rounded bg-[#d97706]" />
            {t('insights.coupling.legendMid')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-1 rounded bg-[#e11d48]" />
            {t('insights.coupling.legendHigh')}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Custom SVG Circular Coupling Network */}
        <div className="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/40 flex items-center justify-center">
          <svg viewBox="0 0 460 400" className="w-full max-w-[460px] h-[360px]">
            {graphData.topEdges.map((edge, idx) => {
              const p1 = graphData.positions.get(edge.fileA);
              const p2 = graphData.positions.get(edge.fileB);
              if (!p1 || !p2) return null;
              const isHighlighted =
                hoveredEdgeIdx === idx ||
                hoveredFile === edge.fileA ||
                hoveredFile === edge.fileB;
              const dimmed =
                (hoveredFile !== null || hoveredEdgeIdx !== null) && !isHighlighted;
              const strokeW = 1.2 + (edge.coChanges / graphData.maxCo) * 3.2;
              const ctrlX = (p1.x + p2.x) * 0.5 * 0.65 + graphData.cx * 0.35;
              const ctrlY = (p1.y + p2.y) * 0.5 * 0.65 + graphData.cy * 0.35;

              return (
                <path
                  key={`${edge.fileA}-${edge.fileB}`}
                  d={`M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`}
                  fill="none"
                  stroke={couplingColor(edge.couplingPct)}
                  strokeWidth={isHighlighted ? strokeW + 1 : strokeW}
                  strokeOpacity={dimmed ? 0.14 : isHighlighted ? 0.95 : 0.65}
                  className="cursor-pointer transition-opacity"
                  onMouseEnter={() => setHoveredEdgeIdx(idx)}
                  onMouseLeave={() => setHoveredEdgeIdx(null)}
                >
                  <title>{`${edge.fileA} ↔ ${edge.fileB}: ${edge.coChanges}x (${edge.couplingPct}%)`}</title>
                </path>
              );
            })}

            {graphData.nodeNames.map((name) => {
              const pos = graphData.positions.get(name);
              if (!pos) return null;
              const isActive = hoveredFile === name;
              const labelX = graphData.cx + Math.cos(pos.angle) * 160;
              const labelY = graphData.cy + Math.sin(pos.angle) * 160;
              const anchor =
                Math.cos(pos.angle) > 0.2
                  ? 'start'
                  : Math.cos(pos.angle) < -0.2
                  ? 'end'
                  : 'middle';

              return (
                <g
                  key={name}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredFile(name)}
                  onMouseLeave={() => setHoveredFile(null)}
                  onClick={() => onOpenFileHistory(name)}
                >
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={isActive ? 6 : 4.5}
                    className={
                      isActive
                        ? 'fill-teal-500 stroke-white dark:stroke-gray-900'
                        : 'fill-gray-700 dark:fill-gray-200 stroke-white dark:stroke-gray-900'
                    }
                    strokeWidth={1.5}
                  >
                    <title>{name}</title>
                  </circle>
                  <text
                    x={labelX}
                    y={labelY + 3}
                    textAnchor={anchor}
                    className={`text-[9px] font-mono ${
                      isActive
                        ? 'fill-teal-600 dark:fill-teal-400 font-bold'
                        : 'fill-gray-600 dark:fill-gray-300'
                    }`}
                  >
                    {shortBasename(name)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Ranked Co-change Pairs */}
        <div className="space-y-2 max-h-[386px] overflow-y-auto pr-1">
          {edges.map((edge, idx) => {
            const isActive =
              hoveredEdgeIdx === idx ||
              hoveredFile === edge.fileA ||
              hoveredFile === edge.fileB;
            return (
              <div
                key={`${edge.fileA}::${edge.fileB}`}
                onMouseEnter={() => setHoveredEdgeIdx(idx)}
                onMouseLeave={() => setHoveredEdgeIdx(null)}
                className={`p-2.5 rounded-lg border transition-colors space-y-1.5 ${
                  isActive
                    ? 'border-teal-400 bg-teal-50/50 dark:bg-teal-950/30'
                    : 'border-gray-200 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-950/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className="font-semibold px-1.5 py-0.5 rounded text-white text-[10px] font-mono"
                    style={{ backgroundColor: couplingColor(edge.couplingPct) }}
                  >
                    {t('insights.coupling.strength', { pct: edge.couplingPct })}
                  </span>
                  <span className="font-mono text-gray-500">
                    {t('insights.coupling.coChanges', { count: edge.coChanges })}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => onOpenFileHistory(edge.fileA)}
                    className="text-left text-gray-800 dark:text-gray-200 hover:text-teal-600 dark:hover:text-teal-400 truncate"
                    title={edge.fileA}
                  >
                    {edge.fileA}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFileHistory(edge.fileB)}
                    className="text-left text-gray-600 dark:text-gray-400 hover:text-teal-600 dark:hover:text-teal-400 truncate"
                    title={edge.fileB}
                  >
                    ↔ {edge.fileB}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
