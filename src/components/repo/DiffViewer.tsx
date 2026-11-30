import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { DiffFile, DiffLine } from '../../types';
import { FileDiff, Split, AlignLeft, RefreshCw, AlertTriangle } from 'lucide-react';

interface DiffViewerProps {
  diffOverride?: DiffFile | null;
  filePathOverride?: string | null;
  badgeOverride?: string;
  loadingOverride?: boolean;
  onLoadFull?: () => void;
}

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.origin === '-') {
      const removed: DiffLine[] = [];
      const added: DiffLine[] = [];
      while (i < lines.length && lines[i].origin === '-') {
        removed.push(lines[i]);
        i += 1;
      }
      while (i < lines.length && lines[i].origin === '+') {
        added.push(lines[i]);
        i += 1;
      }
      const pairCount = Math.max(removed.length, added.length);
      for (let k = 0; k < pairCount; k++) {
        rows.push({
          left: removed[k] ?? null,
          right: added[k] ?? null,
        });
      }
    } else if (line.origin === '+') {
      rows.push({ left: null, right: line });
      i += 1;
    } else {
      rows.push({ left: line, right: line });
      i += 1;
    }
  }
  return rows;
}

export function DiffViewer({
  diffOverride,
  filePathOverride,
  badgeOverride,
  loadingOverride,
  onLoadFull,
}: DiffViewerProps = {}) {
  const { t } = useTranslation('repo');
  const { activeDiff, selectedFilePath, selectedFileStaged, loadingDiff, selectFile } =
    useRepoStore(
      useShallow((s) => ({
        activeDiff: s.activeDiff,
        selectedFilePath: s.selectedFilePath,
        selectedFileStaged: s.selectedFileStaged,
        loadingDiff: s.loadingDiff,
        selectFile: s.selectFile,
      }))
    );
  const { defaultDiffMode, diffFontSize, maxDiffLines } = useWorkspaceStore(
    useShallow((s) => ({
      defaultDiffMode: s.settings.defaultDiffMode,
      diffFontSize: s.settings.diffFontSize,
      maxDiffLines: s.settings.maxDiffLines,
    }))
  );
  const [diffMode, setDiffMode] = useState<'unified' | 'split'>(defaultDiffMode);

  useEffect(() => {
    setDiffMode(defaultDiffMode);
  }, [defaultDiffMode]);

  const effectiveDiff = diffOverride !== undefined ? diffOverride : activeDiff;
  const effectivePath = filePathOverride !== undefined ? filePathOverride : selectedFilePath;
  const effectiveLoading = loadingOverride !== undefined ? loadingOverride : loadingDiff;

  const handleLoadFull = () => {
    if (onLoadFull) {
      onLoadFull();
    } else if (selectedFilePath) {
      void selectFile(selectedFilePath, selectedFileStaged, true);
    }
  };

  if (effectiveLoading) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-400 gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
        <span className="text-xs">{t('diff.computing')}</span>
      </div>
    );
  }

  if (!effectivePath || !effectiveDiff) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <FileDiff className="w-8 h-8 opacity-40" />
        <p className="text-xs">{t('diff.emptyPrompt')}</p>
      </div>
    );
  }

  const { addedLines, deletedLines, hunks, isBinary, isTruncated, totalLines } = effectiveDiff;

  return (
    <div className="flex-1 flex flex-col bg-white dark:bg-gray-900 overflow-hidden font-mono text-xs min-w-0">
      {/* Top Diff Header */}
      <div className="h-9 px-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/60 flex items-center justify-between text-xs font-sans shrink-0">
        <div className="flex items-center gap-2 truncate min-w-0">
          <span className="font-bold text-gray-800 dark:text-gray-200 font-mono text-[11px] truncate">
            {effectivePath}
          </span>
          <span
            className={`text-[10px] px-1.5 py-0.2 rounded font-semibold shrink-0 ${
              badgeOverride
                ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                : selectedFileStaged
                ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
            }`}
          >
            {badgeOverride ||
              (selectedFileStaged ? t('diff.stagedBadge') : t('diff.workingTreeBadge'))}
          </span>
          <div className="flex items-center gap-1 text-[11px] font-mono shrink-0">
            <span className="text-emerald-600 dark:text-emerald-400">+{addedLines}</span>
            <span className="text-rose-600 dark:text-rose-400">-{deletedLines}</span>
          </div>
        </div>

        {/* View mode toggle */}
        <div className="flex items-center gap-1 bg-gray-200 dark:bg-gray-700 p-0.5 rounded text-xs font-sans shrink-0">
          <button
            type="button"
            onClick={() => setDiffMode('unified')}
            className={`p-1 rounded ${
              diffMode === 'unified' ? 'bg-white dark:bg-gray-900 shadow-xs' : 'text-gray-500'
            }`}
            title={t('diff.unifiedTooltip')}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setDiffMode('split')}
            className={`p-1 rounded ${
              diffMode === 'split' ? 'bg-white dark:bg-gray-900 shadow-xs' : 'text-gray-500'
            }`}
            title={t('diff.splitTooltip')}
          >
            <Split className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Large File Truncation Notice */}
      {isTruncated && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 flex items-center justify-between text-[11px] font-sans text-amber-800 dark:text-amber-200 shrink-0">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>
              {t('diff.largeNotice', { lines: totalLines ?? `${maxDiffLines}+` })}
            </span>
          </span>
          <button
            type="button"
            onClick={handleLoadFull}
            className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold"
          >
            {t('diff.loadFull')}
          </button>
        </div>
      )}

      {/* Diff Content Body */}
      <div className="flex-1 overflow-auto p-2">
        {isBinary ? (
          <div className="py-12 text-center text-xs text-gray-400">{t('diff.binaryNotice')}</div>
        ) : hunks.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-400">{t('diff.noChanges')}</div>
        ) : (
          <div className="space-y-4">
            {hunks.map((hunk, hIdx) => (
              <HunkBlock
                key={hIdx}
                hunk={hunk}
                diffMode={diffMode}
                diffFontSize={diffFontSize}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function HunkBlock({
  hunk,
  diffMode,
  diffFontSize,
}: {
  hunk: DiffFile['hunks'][number];
  diffMode: 'unified' | 'split';
  diffFontSize: number;
}) {
  const splitRows = useMemo(
    () => (diffMode === 'split' ? buildSplitRows(hunk.lines) : []),
    [diffMode, hunk.lines]
  );

  return (
    <div className="border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden">
      <div className="bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-1 text-[11px] font-mono border-b border-gray-200 dark:border-gray-800">
        {hunk.header.trim()}
      </div>

      {diffMode === 'unified' ? (
        <div
          className="divide-y divide-gray-100 dark:divide-gray-800/40"
          style={{ fontSize: `${diffFontSize}px` }}
        >
          {hunk.lines.map((line, lIdx) => {
            const isAdded = line.origin === '+';
            const isDeleted = line.origin === '-';
            const bg = isAdded
              ? 'bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : isDeleted
              ? 'bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
              : 'text-gray-800 dark:text-gray-300';

            return (
              <div key={lIdx} className={`flex items-start ${bg} hover:brightness-95`}>
                <span className="w-10 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px]">
                  {line.oldLineno ?? ''}
                </span>
                <span className="w-10 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800">
                  {line.newLineno ?? ''}
                </span>
                <span className="w-4 text-center select-none shrink-0 font-bold">{line.origin}</span>
                <pre className="flex-1 overflow-x-auto whitespace-pre font-mono pr-2">
                  {line.content}
                </pre>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          className="divide-y divide-gray-100 dark:divide-gray-800/40"
          style={{ fontSize: `${diffFontSize}px` }}
        >
          {splitRows.map((row, rIdx) => (
            <div key={rIdx} className="grid grid-cols-2 divide-x divide-gray-200 dark:divide-gray-800">
              <div
                className={`flex items-start min-w-0 ${
                  row.left?.origin === '-'
                    ? 'bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                    : row.left
                    ? 'text-gray-800 dark:text-gray-300'
                    : 'bg-gray-50/60 dark:bg-gray-900/60'
                }`}
              >
                <span className="w-9 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800">
                  {row.left?.oldLineno ?? ''}
                </span>
                <pre className="flex-1 overflow-x-auto whitespace-pre font-mono px-2">
                  {row.left?.content ?? ''}
                </pre>
              </div>

              <div
                className={`flex items-start min-w-0 ${
                  row.right?.origin === '+'
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                    : row.right
                    ? 'text-gray-800 dark:text-gray-300'
                    : 'bg-gray-50/60 dark:bg-gray-900/60'
                }`}
              >
                <span className="w-9 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800">
                  {row.right?.newLineno ?? ''}
                </span>
                <pre className="flex-1 overflow-x-auto whitespace-pre font-mono px-2">
                  {row.right?.content ?? ''}
                </pre>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
