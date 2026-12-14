import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { FileBlameModal } from './dialogs/FileBlameModal';
import { ConflictEditor } from './ConflictEditor';
import { ImageDiffPreview } from './ImageDiffPreview';
import { SubmoduleDiffSummary } from './SubmoduleDiffSummary';
import type { DiffFile, DiffHunk, DiffLine } from '../../types';
import {
  FileDiff,
  Split,
  AlignLeft,
  RefreshCw,
  AlertTriangle,
  Plus,
  Minus,
  RotateCcw,
  Flame,
} from 'lucide-react';

interface DiffViewerProps {
  diffOverride?: DiffFile | null;
  filePathOverride?: string | null;
  badgeOverride?: string;
  revisionOverride?: string;
  loadingOverride?: boolean;
  onLoadFull?: () => void;
}

interface SplitCell {
  line: DiffLine;
  lineIndex: number;
}

interface SplitRow {
  left: SplitCell | null;
  right: SplitCell | null;
}

function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.origin === '-') {
      const removed: SplitCell[] = [];
      const added: SplitCell[] = [];
      while (i < lines.length && lines[i].origin === '-') {
        removed.push({ line: lines[i], lineIndex: i });
        i += 1;
      }
      while (i < lines.length && lines[i].origin === '+') {
        added.push({ line: lines[i], lineIndex: i });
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
      rows.push({ left: null, right: { line, lineIndex: i } });
      i += 1;
    } else {
      const cell: SplitCell = { line, lineIndex: i };
      rows.push({ left: cell, right: cell });
      i += 1;
    }
  }
  return rows;
}

export function DiffViewer({
  diffOverride,
  filePathOverride,
  badgeOverride,
  revisionOverride,
  loadingOverride,
  onLoadFull,
}: DiffViewerProps = {}) {
  const { t } = useTranslation('repo');
  const {
    currentRepoPath,
    activeDiff,
    files,
    selectedFilePath,
    selectedFileStaged,
    loadingDiff,
    selectFile,
    applyHunkAction,
  } = useRepoStore(
    useShallow((s) => ({
      currentRepoPath: s.currentRepoPath,
      activeDiff: s.activeDiff,
      files: s.files,
      selectedFilePath: s.selectedFilePath,
      selectedFileStaged: s.selectedFileStaged,
      loadingDiff: s.loadingDiff,
      selectFile: s.selectFile,
      applyHunkAction: s.applyHunkAction,
    }))
  );
  const { defaultDiffMode, diffFontSize, maxDiffLines, confirmBeforeDiscard } = useWorkspaceStore(
    useShallow((s) => ({
      defaultDiffMode: s.settings.defaultDiffMode,
      diffFontSize: s.settings.diffFontSize,
      maxDiffLines: s.settings.maxDiffLines,
      confirmBeforeDiscard: s.settings.confirmBeforeDiscard,
    }))
  );
  const [diffMode, setDiffMode] = useState<'unified' | 'split'>(defaultDiffMode);
  const [sourceImageKey, setSourceImageKey] = useState<string | null>(null);
  const [busyHunkIdx, setBusyHunkIdx] = useState<number | null>(null);
  const [blameOpen, setBlameOpen] = useState(false);

  useEffect(() => {
    setDiffMode(defaultDiffMode);
  }, [defaultDiffMode]);

  const effectiveDiff = diffOverride !== undefined ? diffOverride : activeDiff;
  const effectivePath = filePathOverride !== undefined ? filePathOverride : selectedFilePath;
  const effectiveLoading = loadingOverride !== undefined ? loadingOverride : loadingDiff;

  const activeFile = useMemo(() => {
    if (diffOverride !== undefined || !selectedFilePath) return null;
    return files.find((f) => f.path === selectedFilePath && f.isStaged === selectedFileStaged) ?? null;
  }, [diffOverride, files, selectedFilePath, selectedFileStaged]);
  const activeFileStatus = activeFile?.status ?? null;

  const canPatchHunks =
    diffOverride === undefined &&
    Boolean(effectivePath) &&
    Boolean(effectiveDiff) &&
    !effectiveDiff?.isBinary &&
    !effectiveDiff?.isTruncated &&
    activeFileStatus !== 'untracked' &&
    activeFileStatus !== 'conflicted';

  const handleHunkPatch = async (
    hIdx: number,
    hunk: DiffHunk,
    action: 'stage' | 'unstage' | 'discard',
    selectedLineIndices?: number[]
  ) => {
    if (!effectivePath || busyHunkIdx !== null) return;

    if (action === 'discard' && confirmBeforeDiscard) {
      const ok = await confirmDialog({
        title: selectedLineIndices?.length ? t('diff.discardSelected', { count: selectedLineIndices.length }) : t('diff.discardHunk'),
        message: selectedLineIndices?.length
          ? t('diff.confirmDiscardLines', { count: selectedLineIndices.length, path: effectivePath })
          : t('diff.confirmDiscardHunk', { path: effectivePath }),
        danger: true,
      });
      if (!ok) return;
    }

    setBusyHunkIdx(hIdx);
    try {
      await applyHunkAction(effectivePath, hunk, action, selectedLineIndices);
    } finally {
      setBusyHunkIdx(null);
    }
  };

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

  if (
    activeFileStatus === 'conflicted' &&
    diffOverride === undefined &&
    currentRepoPath &&
    effectivePath
  ) {
    return <ConflictEditor repoPath={currentRepoPath} filePath={effectivePath} />;
  }

  if (activeFile?.isSubmodule && currentRepoPath) {
    return <SubmoduleDiffSummary repoPath={currentRepoPath} path={activeFile.path} staged={activeFile.isStaged} />;
  }

  if (!effectivePath || !effectiveDiff) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <FileDiff className="w-8 h-8 opacity-40" />
        <p className="text-xs">{t('diff.emptyPrompt')}</p>
      </div>
    );
  }

  const { addedLines, deletedLines, hunks, isBinary, isTruncated, totalLines, imageDiff } = effectiveDiff;
  const imageKey = JSON.stringify([
    currentRepoPath, revisionOverride ?? badgeOverride, effectivePath, diffOverride === undefined && selectedFileStaged,
  ]);
  const canShowSource = imageDiff && !isBinary &&
    [effectiveDiff.oldPath, effectiveDiff.newPath].some((path) => path?.toLowerCase().endsWith('.svg'));
  const imagePreview = canShowSource && sourceImageKey === imageKey ? undefined : imageDiff;
  const showText = !imagePreview && !isBinary;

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
          {showText && (
            <div className="flex items-center gap-1 text-[11px] font-mono shrink-0">
              <span className="text-emerald-600 dark:text-emerald-400">+{addedLines}</span>
              <span className="text-rose-600 dark:text-rose-400">-{deletedLines}</span>
            </div>
          )}
        </div>

        {/* View mode toggle + Blame */}
        <div className="flex items-center gap-2 font-sans shrink-0">
          {canShowSource && (
            <button
              type="button"
              onClick={() => setSourceImageKey(imagePreview ? imageKey : null)}
              className="rounded border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:border-teal-500 hover:text-teal-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:text-teal-400"
            >
              {imagePreview ? t('diff.image.viewSource') : t('diff.image.viewImage')}
            </button>
          )}
          {showText && currentRepoPath && activeFileStatus !== 'untracked' && (
            <button
              type="button"
              onClick={() => setBlameOpen(true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:border-teal-500 hover:text-teal-600 dark:hover:text-teal-400 text-[11px] font-medium transition-colors"
              title={t('diff.blameTooltip')}
            >
              <Flame className="w-3 h-3 text-teal-600 dark:text-teal-400" />
              <span>{t('diff.blameButton')}</span>
            </button>
          )}
          {showText && (
            <div className="flex items-center gap-1 bg-gray-200 dark:bg-gray-700 p-0.5 rounded text-xs">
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
          )}
        </div>
      </div>

      {/* Large File Truncation Notice */}
      {showText && isTruncated && (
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
      {imagePreview ? (
        <ImageDiffPreview {...imagePreview} />
      ) : (
        <div className="flex-1 overflow-auto p-2">
          {isBinary ? (
            <div className="py-12 text-center text-xs text-gray-400">{t('diff.binaryNotice')}</div>
          ) : hunks.length === 0 ? (
            <div className="py-12 text-center text-xs text-gray-400">{t('diff.noChanges')}</div>
          ) : (
            <div className="space-y-4">
              {hunks.map((hunk, hIdx) => (
                <HunkBlock
                  key={`${effectivePath}-${selectedFileStaged}-${hIdx}-${hunk.header}`}
                  hunk={hunk}
                  diffMode={diffMode}
                  diffFontSize={diffFontSize}
                  interactive={canPatchHunks}
                  isStaged={selectedFileStaged}
                  isBusy={busyHunkIdx === hIdx}
                  disabled={busyHunkIdx !== null}
                  onPatch={(action, selectedLineIndices) =>
                    void handleHunkPatch(hIdx, hunk, action, selectedLineIndices)
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}

      {blameOpen && (
        <FileBlameModal
          repoPath={currentRepoPath}
          filePath={effectivePath}
          initialRevision={revisionOverride ?? (diffOverride === undefined && selectedFileStaged ? 'HEAD' : undefined)}
          onClose={() => setBlameOpen(false)}
        />
      )}
    </div>
  );
}

function HunkBlock({
  hunk,
  diffMode,
  diffFontSize,
  interactive,
  isStaged,
  isBusy,
  disabled,
  onPatch,
}: {
  hunk: DiffFile['hunks'][number];
  diffMode: 'unified' | 'split';
  diffFontSize: number;
  interactive: boolean;
  isStaged: boolean;
  isBusy: boolean;
  disabled: boolean;
  onPatch: (action: 'stage' | 'unstage' | 'discard', selectedLineIndices?: number[]) => void;
}) {
  const { t } = useTranslation('repo');
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);

  useEffect(() => {
    setSelectedIndices(new Set());
    setLastClickedIdx(null);
  }, [hunk]);

  const splitRows = useMemo(
    () => (diffMode === 'split' ? buildSplitRows(hunk.lines) : []),
    [diffMode, hunk.lines]
  );

  const toggleLineSelection = (lineIndex: number, shiftKey: boolean) => {
    if (!interactive || disabled) return;
    const line = hunk.lines[lineIndex];
    if (!line || (line.origin !== '+' && line.origin !== '-')) return;

    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIdx !== null) {
        const start = Math.min(lastClickedIdx, lineIndex);
        const end = Math.max(lastClickedIdx, lineIndex);
        for (let idx = start; idx <= end; idx++) {
          const item = hunk.lines[idx];
          if (item && (item.origin === '+' || item.origin === '-')) {
            next.add(idx);
          }
        }
      } else if (next.has(lineIndex)) {
        next.delete(lineIndex);
      } else {
        next.add(lineIndex);
      }
      return next;
    });
    setLastClickedIdx(lineIndex);
  };

  const selectedArray = useMemo(
    () => Array.from(selectedIndices).sort((a, b) => a - b),
    [selectedIndices]
  );

  return (
    <div className="border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden">
      <div className="bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-1 text-[11px] font-mono border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="truncate">{hunk.header.trim()}</span>
          {interactive && (
            <span className="hidden lg:inline font-sans text-[10px] text-blue-600/70 dark:text-blue-300/60">
              {t('diff.lineSelectHint')}
            </span>
          )}
        </div>

        {interactive && (
          <div className="flex items-center gap-1 font-sans shrink-0">
            {selectedArray.length > 0 && (
              <>
                {isStaged ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onPatch('unstage', selectedArray)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-semibold disabled:opacity-50 transition-colors"
                  >
                    <Minus className="w-3 h-3" />
                    <span>{t('diff.unstageSelected', { count: selectedArray.length })}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onPatch('stage', selectedArray)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-semibold disabled:opacity-50 transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{t('diff.stageSelected', { count: selectedArray.length })}</span>
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onPatch('discard', selectedArray)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold disabled:opacity-50 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t('diff.discardSelected', { count: selectedArray.length })}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setSelectedIndices(new Set());
                    setLastClickedIdx(null);
                  }}
                  className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-[10px] font-medium disabled:opacity-50"
                >
                  {t('diff.clearLineSelection')}
                </button>
                <span className="mx-0.5 h-3 w-px bg-blue-200 dark:bg-blue-800" />
              </>
            )}

            {isStaged ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPatch('unstage')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 text-[10px] font-semibold disabled:opacity-50 transition-colors"
              >
                <Minus className="w-3 h-3 text-amber-600" />
                <span>{isBusy ? '...' : t('diff.unstageHunk')}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPatch('stage')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-gray-900 border border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-[10px] font-semibold disabled:opacity-50 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isBusy ? '...' : t('diff.stageHunk')}</span>
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPatch('discard')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-gray-900 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-[10px] font-semibold disabled:opacity-50 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('diff.discardHunk')}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {diffMode === 'unified' ? (
        <div
          className="divide-y divide-gray-100 dark:divide-gray-800/40"
          style={{ fontSize: `${diffFontSize}px` }}
        >
          {hunk.lines.map((line, lIdx) => {
            const isAdded = line.origin === '+';
            const isDeleted = line.origin === '-';
            const isChangeable = isAdded || isDeleted;
            const isSelected = selectedIndices.has(lIdx);
            const bg = isSelected
              ? 'bg-teal-100/90 dark:bg-teal-900/60 text-gray-900 dark:text-teal-50 ring-1 ring-inset ring-teal-500/40'
              : isAdded
              ? 'bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : isDeleted
              ? 'bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
              : 'text-gray-800 dark:text-gray-300';

            return (
              <div key={lIdx} className={`flex items-start ${bg} hover:brightness-95`}>
                <button
                  type="button"
                  disabled={!interactive || !isChangeable}
                  onClick={(e) => toggleLineSelection(lIdx, e.shiftKey)}
                  className={`flex items-center shrink-0 select-none ${
                    interactive && isChangeable
                      ? 'cursor-pointer hover:bg-teal-500/15'
                      : 'cursor-default'
                  }`}
                  tabIndex={interactive && isChangeable ? 0 : -1}
                >
                  <span className="w-10 text-right pr-2 text-gray-400 font-mono text-[10px]">
                    {line.oldLineno ?? ''}
                  </span>
                  <span className="w-10 text-right pr-2 text-gray-400 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800">
                    {line.newLineno ?? ''}
                  </span>
                  <span className="w-4 text-center font-bold">
                    {isSelected ? '✓' : line.origin}
                  </span>
                </button>
                <pre className="flex-1 overflow-x-auto whitespace-pre font-mono pr-2 select-text">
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
          {splitRows.map((row, rIdx) => {
            const leftChangeable = row.left?.line.origin === '-';
            const leftSelected =
              row.left !== null && leftChangeable && selectedIndices.has(row.left.lineIndex);
            const rightChangeable = row.right?.line.origin === '+';
            const rightSelected =
              row.right !== null && rightChangeable && selectedIndices.has(row.right.lineIndex);

            return (
              <div
                key={rIdx}
                className="grid grid-cols-2 divide-x divide-gray-200 dark:divide-gray-800"
              >
                <div
                  className={`flex items-start min-w-0 ${
                    leftSelected
                      ? 'bg-teal-100/90 dark:bg-teal-900/60 text-gray-900 dark:text-teal-50 ring-1 ring-inset ring-teal-500/40'
                      : leftChangeable
                      ? 'bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                      : row.left
                      ? 'text-gray-800 dark:text-gray-300'
                      : 'bg-gray-50/60 dark:bg-gray-900/60'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!interactive || !leftChangeable}
                    onClick={(e) =>
                      row.left && toggleLineSelection(row.left.lineIndex, e.shiftKey)
                    }
                    className={`w-9 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800 ${
                      interactive && leftChangeable
                        ? 'cursor-pointer hover:bg-teal-500/15'
                        : 'cursor-default'
                    }`}
                    tabIndex={interactive && leftChangeable ? 0 : -1}
                  >
                    {leftSelected ? '✓' : row.left?.line.oldLineno ?? ''}
                  </button>
                  <pre className="flex-1 overflow-x-auto whitespace-pre font-mono px-2 select-text">
                    {row.left?.line.content ?? ''}
                  </pre>
                </div>

                <div
                  className={`flex items-start min-w-0 ${
                    rightSelected
                      ? 'bg-teal-100/90 dark:bg-teal-900/60 text-gray-900 dark:text-teal-50 ring-1 ring-inset ring-teal-500/40'
                      : rightChangeable
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                      : row.right
                      ? 'text-gray-800 dark:text-gray-300'
                      : 'bg-gray-50/60 dark:bg-gray-900/60'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!interactive || !rightChangeable}
                    onClick={(e) =>
                      row.right && toggleLineSelection(row.right.lineIndex, e.shiftKey)
                    }
                    className={`w-9 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800 ${
                      interactive && rightChangeable
                        ? 'cursor-pointer hover:bg-teal-500/15'
                        : 'cursor-default'
                    }`}
                    tabIndex={interactive && rightChangeable ? 0 : -1}
                  >
                    {rightSelected ? '✓' : row.right?.line.newLineno ?? ''}
                  </button>
                  <pre className="flex-1 overflow-x-auto whitespace-pre font-mono px-2 select-text">
                    {row.right?.line.content ?? ''}
                  </pre>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
