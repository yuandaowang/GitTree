import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import type { ConflictFile } from '../../types';
import { tauriApi } from '../../lib/tauri';
import {
  parseConflicts,
  renderResolution,
  type BlockChoice,
  type BlockResolution,
  type ParsedConflicts,
} from '../../lib/conflictParser';
import { confirmDialog } from '../../stores/useConfirmStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

interface ConflictEditorProps {
  repoPath: string;
  filePath: string;
}

const CHOICES = ['current', 'incoming', 'both-current', 'both-incoming', 'manual'] as const;

export function ConflictEditor({ repoPath, filePath }: ConflictEditorProps) {
  const { t } = useTranslation('repo');
  const loadRepoData = useRepoStore((s) => s.loadRepoData);
  const resolveConflict = useRepoStore((s) => s.resolveConflict);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictFile | null>(null);
  const [choices, setChoices] = useState<Record<number, BlockResolution>>({});
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [focusIndex, setFocusIndex] = useState(-1);
  const blockRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void tauriApi
      .getConflictFile(repoPath, filePath)
      .then((next) => {
        if (cancelled) return;
        setConflict(next);
        setChoices({});
        setFocusIndex(-1);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, filePath, reloadKey]);

  const parsed = useMemo<ParsedConflicts | null>(() => {
    if (!conflict || conflict.isBinary) return null;
    if (conflict.conflictKind === 'deleted_by_us' || conflict.conflictKind === 'deleted_by_them') {
      return null;
    }
    return parseConflicts(conflict.working, conflict.currentOnTop);
  }, [conflict]);

  const blockCount = parsed?.segments.filter((segment) => segment.kind === 'conflict').length ?? 0;
  let remaining = 0;
  for (let id = 0; id < blockCount; id += 1) {
    if ((choices[id]?.choice ?? 'unset') === 'unset') remaining += 1;
  }

  const refresh = async () => {
    await loadRepoData({ silent: true });
    void useWorkspaceStore.getState().refreshSingleProjectByPath(repoPath);
  };

  const setChoice = (id: number, choice: BlockChoice, fallback = '') => {
    setChoices((current) => ({
      ...current,
      [id]: {
        choice,
        manual: choice === 'manual' ? current[id]?.manual || fallback : current[id]?.manual ?? '',
      },
    }));
  };

  const setAll = (choice: 'current' | 'incoming') => {
    if (!parsed) return;
    const next: Record<number, BlockResolution> = {};
    for (const segment of parsed.segments) {
      if (segment.kind === 'conflict') next[segment.block.id] = { choice, manual: '' };
    }
    setChoices(next);
  };

  const jump = (direction: 1 | -1) => {
    if (blockCount === 0) return;
    const next =
      focusIndex === -1
        ? direction === 1
          ? 0
          : blockCount - 1
        : (focusIndex + direction + blockCount) % blockCount;
    setFocusIndex(next);
    blockRefs.current[next]?.scrollIntoView({ block: 'center' });
  };

  const markResolved = async () => {
    if (!parsed || remaining > 0 || busy) return;
    const content = renderResolution(parsed, choices);
    if (content === null) return;
    setBusy(true);
    try {
      await tauriApi.saveConflictResolution(repoPath, filePath, content, true);
      await refresh();
    } catch (err: unknown) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    const ok = await confirmDialog({
      title: t('conflictEditor.diff3ConfirmTitle'),
      message: t('conflictEditor.diff3Confirm'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await tauriApi.checkoutConflictStyle(repoPath, filePath, 'diff3');
      setReloadKey((value) => value + 1);
    } catch (err: unknown) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const resolvePresence = async (keep: boolean) => {
    setBusy(true);
    try {
      await tauriApi.resolveDeleteConflict(repoPath, filePath, keep);
      await refresh();
    } catch (err: unknown) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="flex-1 flex items-center justify-center text-xs text-gray-400">{t('conflictEditor.loading')}</div>;
  }

  const wholeFileFallback = (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => void resolveConflict(filePath, 'ours')} className="px-2.5 py-1 rounded bg-teal-600 text-white">
        {t('conflictEditor.keepCurrent')}
      </button>
      <button type="button" onClick={() => void resolveConflict(filePath, 'theirs')} className="px-2.5 py-1 rounded border border-gray-300 dark:border-gray-700">
        {t('conflictEditor.takeIncoming')}
      </button>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-gray-900 font-sans">
      <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <div className="font-semibold text-gray-800 dark:text-gray-100 truncate">{filePath}</div>
          <div className="text-gray-500">
            {parsed ? (remaining === 0 ? t('conflictEditor.resolved') : t('conflictEditor.remaining', { count: remaining })) : null}
            {conflict?.isReplay ? ` · ${t('conflictEditor.replayHint')}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {parsed && (
            <>
              <button type="button" onClick={() => jump(-1)} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800" aria-label={t('conflictEditor.prev')}>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => jump(1)} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800" aria-label={t('conflictEditor.next')}>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => setAll('current')} className="px-2 py-1 rounded border border-gray-200 dark:border-gray-700">
                {t('conflictEditor.useForAllCurrent')}
              </button>
              <button type="button" onClick={() => setAll('incoming')} className="px-2 py-1 rounded border border-gray-200 dark:border-gray-700">
                {t('conflictEditor.useForAllIncoming')}
              </button>
              <button type="button" onClick={() => void regenerate()} className="px-2 py-1 rounded border border-gray-200 dark:border-gray-700">
                {t('conflictEditor.diff3')}
              </button>
              <button
                type="button"
                disabled={remaining > 0 || busy}
                onClick={() => void markResolved()}
                className="px-2.5 py-1 rounded bg-teal-600 text-white disabled:opacity-40"
              >
                {t('conflictEditor.markResolved')}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-3 text-xs">
        {error && (
          <div className="px-3 py-2 rounded border border-rose-200 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-200">
            {error}
          </div>
        )}

        {conflict?.isBinary && (
          <div className="space-y-3">
            <p className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
              <AlertTriangle className="w-3.5 h-3.5" /> {t('conflictEditor.binary')}
            </p>
            {wholeFileFallback}
          </div>
        )}

        {conflict && (conflict.conflictKind === 'deleted_by_us' || conflict.conflictKind === 'deleted_by_them') && (
          <div className="space-y-3">
            <p>{t(conflict.conflictKind === 'deleted_by_us' ? 'conflictEditor.deletedByUs' : 'conflictEditor.deletedByThem')}</p>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void resolvePresence(true)} className="px-2.5 py-1 rounded bg-teal-600 text-white">
                {t('conflictEditor.keepFile')}
              </button>
              <button type="button" disabled={busy} onClick={() => void resolvePresence(false)} className="px-2.5 py-1 rounded bg-rose-600 text-white">
                {t('conflictEditor.deleteFile')}
              </button>
            </div>
          </div>
        )}

        {conflict && !conflict.isBinary && conflict.conflictKind !== 'deleted_by_us' && conflict.conflictKind !== 'deleted_by_them' && !parsed && (
          <div className="space-y-3">
            <p className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
              <AlertTriangle className="w-3.5 h-3.5" /> {t('conflictEditor.parseFailed')}
            </p>
            {wholeFileFallback}
          </div>
        )}

        {parsed?.segments.map((segment, index) => {
          if (segment.kind === 'text') {
            return (
              <pre key={`text-${index}`} className="font-mono whitespace-pre-wrap text-gray-600 dark:text-gray-300">
                {segment.lines.join('\n')}
              </pre>
            );
          }
          const { block } = segment;
          const choice = choices[block.id]?.choice ?? 'unset';
          const sideText = (lines: string[]) => (lines.length > 0 ? lines.join('\n') : t('conflictEditor.emptySide'));
          return (
            <div
              key={block.id}
              ref={(node) => {
                blockRefs.current[block.id] = node;
              }}
              className={`rounded-lg border overflow-hidden ${
                focusIndex === block.id
                  ? 'border-teal-500 ring-1 ring-teal-500/40'
                  : 'border-amber-200 dark:border-amber-900'
              }`}
            >
              <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap gap-1">
                {CHOICES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setFocusIndex(block.id);
                      setChoice(block.id, item, block.current.join('\n'));
                    }}
                    className={`px-2 py-0.5 rounded ${choice === item ? 'bg-teal-600 text-white' : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700'}`}
                  >
                    {t(`conflictEditor.choice.${item}`)}
                  </button>
                ))}
              </div>
              {block.base !== null && (
                <pre className="px-3 py-2 font-mono whitespace-pre-wrap text-gray-400 border-t border-amber-100 dark:border-amber-950">
                  {t('conflictEditor.base')}: {sideText(block.base)}
                </pre>
              )}
              <div className="grid grid-cols-2 border-t border-amber-100 dark:border-amber-950">
                <pre className="px-3 py-2 font-mono whitespace-pre-wrap border-r border-amber-100 dark:border-amber-950">
                  <span className="block text-[10px] text-gray-400 mb-1">{t('conflictEditor.current')}</span>
                  {sideText(block.current)}
                </pre>
                <pre className="px-3 py-2 font-mono whitespace-pre-wrap">
                  <span className="block text-[10px] text-gray-400 mb-1">{t('conflictEditor.incoming')}</span>
                  {sideText(block.incoming)}
                </pre>
              </div>
              {choice === 'manual' && (
                <textarea
                  value={choices[block.id]?.manual ?? ''}
                  onChange={(event) =>
                    setChoices((current) => ({
                      ...current,
                      [block.id]: { choice: 'manual', manual: event.target.value },
                    }))
                  }
                  className="w-full min-h-20 px-3 py-2 font-mono border-t border-amber-100 dark:border-amber-950 bg-white dark:bg-gray-950"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
