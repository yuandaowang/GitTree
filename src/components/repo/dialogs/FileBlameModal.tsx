import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Flame,
  X,
  Search,
  RefreshCw,
  GitCommit,
  ArrowUpLeft,
  AlertTriangle,
} from 'lucide-react';
import { tauriApi } from '../../../lib/tauri';
import { formatDateTime, formatRelativeTime } from '../../../lib/format';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import type { BlameLineInfo, FileBlameResult } from '../../../types';

interface FileBlameModalProps {
  repoPath: string | null;
  filePath: string | null;
  initialRevision?: string;
  onClose: () => void;
}

const ZERO_SHA = '0000000000000000000000000000000000000000';

function ageStripColor(ts: number, minTs: number, maxTs: number): string {
  if (ts <= 0) return 'bg-gray-300 dark:bg-gray-700';
  if (maxTs <= minTs) return 'bg-teal-500';
  const ratio = Math.max(0, Math.min(1, (ts - minTs) / (maxTs - minTs)));
  if (ratio >= 0.85) return 'bg-emerald-500';
  if (ratio >= 0.6) return 'bg-teal-500';
  if (ratio >= 0.35) return 'bg-amber-400';
  if (ratio >= 0.15) return 'bg-sky-400';
  return 'bg-slate-400 dark:bg-slate-600';
}

export function FileBlameModal({
  repoPath,
  filePath,
  initialRevision,
  onClose,
}: FileBlameModalProps) {
  const { t } = useTranslation('repo');
  const diffFontSize = useWorkspaceStore((s) => s.settings.diffFontSize);
  const [revision, setRevision] = useState<string | undefined>(initialRevision);
  const [blame, setBlame] = useState<FileBlameResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeCommitId, setActiveCommitId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isOpen = Boolean(repoPath && filePath);
  useEscapeKey(isOpen, onClose);

  useEffect(() => {
    setRevision(initialRevision);
  }, [initialRevision, filePath]);

  const loadBlame = useCallback(
    async (rev?: string) => {
      if (!repoPath || !filePath) return;
      setLoading(true);
      try {
        const res = await tauriApi.getFileBlame(repoPath, filePath, rev);
        setBlame(res);
        setActiveCommitId(null);
      } catch (e: unknown) {
        toast.error(String(e));
        setBlame(null);
      } finally {
        setLoading(false);
      }
    },
    [repoPath, filePath]
  );

  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    void loadBlame(revision);
  }, [isOpen, revision, loadBlame]);

  const filteredLines = useMemo<BlameLineInfo[]>(() => {
    if (!blame) return [];
    const q = search.trim().toLowerCase();
    if (!q) return blame.lines;
    return blame.lines.filter(
      (l) =>
        l.content.toLowerCase().includes(q) ||
        l.authorName.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.shortId.toLowerCase().includes(q)
    );
  }, [blame, search]);

  const rowVirtualizer = useVirtualizer({
    count: filteredLines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => Math.max(22, diffFontSize + 10),
    overscan: 20,
  });

  const inspectedLine = useMemo(() => {
    if (!blame || !activeCommitId) return null;
    return blame.lines.find((l) => l.commitId === activeCommitId) ?? null;
  }, [blame, activeCommitId]);

  if (!isOpen || !filePath) return null;

  const handleJumpCommit = (commitId: string) => {
    if (commitId === ZERO_SHA) return;
    onClose();
    const repoStore = useRepoStore.getState();
    repoStore.setViewMode('history');
    void repoStore.setSelectedCommitId(commitId);
  };

  const handleBlameParent = (commitId: string) => {
    if (commitId === ZERO_SHA) return;
    setRevision(`${commitId}~1`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl h-[86vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  {t('dialogs.blame.title')}
                </h3>
                {blame && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-teal-700 dark:text-teal-300">
                    {blame.revision}
                  </span>
                )}
              </div>
              <p className="text-[11px] font-mono text-gray-500 dark:text-gray-400 truncate">
                {filePath}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative w-60">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('dialogs.blame.searchPlaceholder')}
                className="w-full h-7 pl-8 pr-2.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
              />
            </div>

            {/* Age Heatmap Legend */}
            <div className="hidden md:flex items-center gap-1.5 text-[10px] text-gray-500">
              <span>{t('dialogs.blame.ageLegendOld')}</span>
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-400" />
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-400" />
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" />
              <span className="w-2.5 h-2.5 rounded-xs bg-teal-500" />
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
              <span>{t('dialogs.blame.ageLegendNew')}</span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Truncation Notice */}
        {blame?.truncated && (
          <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 flex items-center gap-1.5 text-[11px] text-amber-800 dark:text-amber-200 shrink-0">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>{t('dialogs.blame.truncatedNotice', { total: blame.totalLines })}</span>
          </div>
        )}

        {/* Active Commit Action Bar */}
        {inspectedLine && (
          <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-800 bg-teal-50/70 dark:bg-teal-950/30 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300 shrink-0">
                {inspectedLine.shortId}
              </span>
              <span className="font-semibold text-gray-900 dark:text-white truncate">
                {inspectedLine.commitId === ZERO_SHA
                  ? t('dialogs.blame.uncommitted')
                  : inspectedLine.summary}
              </span>
              <span className="text-[11px] text-gray-500 shrink-0">
                {inspectedLine.authorName} ·{' '}
                {inspectedLine.timestamp > 0
                  ? formatDateTime(inspectedLine.timestamp)
                  : ''}
              </span>
            </div>

            {inspectedLine.commitId !== ZERO_SHA && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleBlameParent(inspectedLine.commitId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-teal-500"
                >
                  <ArrowUpLeft className="w-3 h-3" />
                  <span>{t('dialogs.blame.blameParent')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleJumpCommit(inspectedLine.commitId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-teal-600 hover:bg-teal-700 text-white"
                >
                  <GitCommit className="w-3 h-3" />
                  <span>{t('dialogs.blame.jumpCommit')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Virtualized Blame Lines */}
        <div ref={scrollRef} className="flex-1 overflow-auto font-mono">
          {loading ? (
            <div className="h-full flex items-center justify-center text-gray-400 gap-2 font-sans">
              <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
              <span className="text-xs">{t('dialogs.blame.loading')}</span>
            </div>
          ) : filteredLines.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-gray-400 font-sans">
              {t('dialogs.blame.empty')}
            </div>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
                fontSize: `${diffFontSize}px`,
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const line = filteredLines[virtualRow.index];
                const prevLine =
                  virtualRow.index > 0 ? filteredLines[virtualRow.index - 1] : null;
                const sameAsPrev =
                  prevLine !== null && prevLine.commitId === line.commitId && !search.trim();
                const isCommitActive = activeCommitId === line.commitId;
                const isUncommitted = line.commitId === ZERO_SHA;
                const stripClass = ageStripColor(
                  line.timestamp,
                  blame?.minTimestamp ?? 0,
                  blame?.maxTimestamp ?? 0
                );

                return (
                  <div
                    key={virtualRow.key}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    onClick={() => setActiveCommitId(line.commitId)}
                    className={`flex items-center border-b ${
                      sameAsPrev
                        ? 'border-transparent'
                        : 'border-gray-100 dark:border-gray-800/60'
                    } ${
                      isCommitActive
                        ? 'bg-teal-50/90 dark:bg-teal-950/40'
                        : 'hover:bg-gray-50 dark:hover:bg-gray-800/40'
                    } cursor-pointer`}
                  >
                    {/* Age Heat Strip */}
                    <span className={`w-1 h-full shrink-0 ${stripClass}`} />

                    {/* Blame Gutter */}
                    <div
                      className="w-72 shrink-0 px-2.5 flex items-center justify-between gap-2 text-[11px] font-sans border-r border-gray-200 dark:border-gray-800 select-none overflow-hidden"
                      title={
                        isUncommitted
                          ? t('dialogs.blame.uncommitted')
                          : `${line.shortId} · ${line.authorName}\n${line.summary}`
                      }
                    >
                      {!sameAsPrev ? (
                        <>
                          <span className="truncate font-medium text-gray-700 dark:text-gray-300">
                            {isUncommitted ? t('dialogs.blame.uncommitted') : line.authorName}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-gray-400">
                            <span>
                              {line.timestamp > 0
                                ? formatRelativeTime(new Date(line.timestamp * 1000).toISOString())
                                : '—'}
                            </span>
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                handleJumpCommit(line.commitId);
                              }}
                              className={`px-1 rounded ${
                                isUncommitted
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-teal-700 dark:text-teal-300 hover:underline'
                              }`}
                            >
                              {isUncommitted ? 'WIP' : line.shortId}
                            </span>
                          </div>
                        </>
                      ) : (
                        <span className="text-gray-300 dark:text-gray-700 text-[10px]">│</span>
                      )}
                    </div>

                    {/* Line Number */}
                    <span className="w-12 text-right pr-2.5 text-[10px] text-gray-400 select-none shrink-0 border-r border-gray-100 dark:border-gray-800/60">
                      {line.lineNo}
                    </span>

                    {/* Source Code */}
                    <pre className="flex-1 px-3 whitespace-pre overflow-hidden text-ellipsis text-gray-800 dark:text-gray-200 select-text">
                      {line.content}
                    </pre>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
