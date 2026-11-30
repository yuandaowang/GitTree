import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  GitCommit,
  X,
  ArrowUp,
  ArrowDown,
  Play,
  AlertTriangle,
  SkipForward,
  RotateCcw,
  FileText,
  Layers,
} from 'lucide-react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { isProtectedBranch } from '../../../lib/protectedBranch';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { tauriApi } from '../../../lib/tauri';
import type { CommitInfo, RebaseStateInfo, RebaseTodoAction } from '../../../types';

interface RebaseRow {
  commit: CommitInfo;
  action: RebaseTodoAction;
  newMessage: string;
}

const ACTION_BADGE_CLASSES: Record<RebaseTodoAction, string> = {
  pick: 'bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-800',
  reword:
    'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-300 dark:border-blue-800',
  squash:
    'bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 border-violet-300 dark:border-violet-800',
  fixup:
    'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800',
  drop: 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800',
};

export function InteractiveRebaseModal() {
  const { t } = useTranslation(['repo', 'common']);
  const {
    activeModal,
    setActiveModal,
    currentRepoPath,
    rebaseBaseCommitId,
    loadRepoData,
    setViewMode,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      currentRepoPath: s.currentRepoPath,
      rebaseBaseCommitId: s.rebaseBaseCommitId,
      loadRepoData: s.loadRepoData,
      setViewMode: s.setViewMode,
    }))
  );

  const isOpen = activeModal === 'interactiveRebase';
  useEscapeKey(isOpen, () => setActiveModal(null));

  const [baseInput, setBaseInput] = useState('HEAD~5');
  const [loadedBase, setLoadedBase] = useState('HEAD~5');
  const [rows, setRows] = useState<RebaseRow[]>([]);
  const [rebaseState, setRebaseState] = useState<RebaseStateInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);

  const loadPlan = useCallback(
    async (base: string) => {
      if (!currentRepoPath) return;
      setLoading(true);
      try {
        const state = await tauriApi.getRebaseState(currentRepoPath);
        setRebaseState(state);
        if (state.inProgress) {
          setRows([]);
          return;
        }
        const commits = await tauriApi.getRebaseCommits(currentRepoPath, base);
        setLoadedBase(base);
        setRows(
          commits.map((commit) => ({
            commit,
            action: 'pick',
            newMessage: commit.message.trim() || commit.summary,
          }))
        );
      } catch (e: unknown) {
        toast.error(t('dialogs.interactiveRebase.toastFailed', { error: String(e) }));
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [currentRepoPath, t]
  );

  useEffect(() => {
    if (!isOpen) return;
    const initialBase = rebaseBaseCommitId || 'HEAD~5';
    setBaseInput(initialBase);
    void loadPlan(initialBase);
  }, [isOpen, rebaseBaseCommitId, loadPlan]);

  const previewStats = useMemo(() => {
    let kept = 0;
    let dropped = 0;
    let combined = 0;
    let firstKeptInvalid = false;
    let seenKept = false;

    for (const r of rows) {
      if (r.action === 'drop') {
        dropped += 1;
        continue;
      }
      if (!seenKept) {
        seenKept = true;
        if (r.action === 'squash' || r.action === 'fixup') {
          firstKeptInvalid = true;
        }
      }
      if (r.action === 'squash' || r.action === 'fixup') {
        combined += 1;
      } else {
        kept += 1;
      }
    }

    return { kept, dropped, combined, firstKeptInvalid };
  }, [rows]);

  if (!isOpen) return null;

  const moveRow = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= rows.length) return;
    setRows((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(nextIdx, 0, item);
      return next;
    });
  };

  const updateRowAction = (idx: number, action: RebaseTodoAction) => {
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, action } : row))
    );
  };

  const updateRowMessage = (idx: number, newMessage: string) => {
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, newMessage } : row))
    );
  };

  const handleExecute = async () => {
    if (!currentRepoPath || rows.length === 0 || previewStats.firstKeptInvalid || running) return;
    setRunning(true);
    try {
      const currentBranch = useRepoStore.getState().branches.find((branch) => branch.isCurrent && !branch.isRemote)?.name;
      const confirmBranch =
        currentBranch &&
        isProtectedBranch(currentBranch, useWorkspaceStore.getState().settings.protectedBranches)
          ? currentBranch
          : undefined;
      if (confirmBranch) {
        const ok = await confirmDialog({
          title: t('dialogs.interactiveRebase.title'),
          message: confirmBranch,
          danger: true,
          requireText: confirmBranch,
        });
        if (!ok) {
          setRunning(false);
          return;
        }
      }
      const res = await tauriApi.gitInteractiveRebase(
        currentRepoPath,
        loadedBase,
        rows.map((r) => ({
          commitId: r.commit.id,
          action: r.action,
          newMessage: r.action === 'reword' ? r.newMessage : null,
        })),
        confirmBranch
      );
      await loadRepoData({ silent: true });

      if (res.success) {
        toast.success(t('dialogs.interactiveRebase.toastSuccess'));
        setActiveModal(null);
        return;
      }

      const nextState = await tauriApi.getRebaseState(currentRepoPath);
      setRebaseState(nextState);
      if (nextState.inProgress) {
        toast.error(t('dialogs.interactiveRebase.toastPaused'));
      } else {
        toast.error(
          t('dialogs.interactiveRebase.toastFailed', { error: res.stderr || res.stdout })
        );
      }
    } catch (e: unknown) {
      toast.error(t('dialogs.interactiveRebase.toastFailed', { error: String(e) }));
    } finally {
      setRunning(false);
    }
  };

  const handleRebaseAction = async (action: 'continue' | 'skip' | 'abort') => {
    if (!currentRepoPath || running) return;
    setRunning(true);
    try {
      const res = await tauriApi.gitRebaseAction(currentRepoPath, action);
      await loadRepoData({ silent: true });
      if (res.success) {
        toast.success(
          action === 'abort'
            ? t('dialogs.interactiveRebase.toastAborted')
            : t('dialogs.interactiveRebase.toastContinued')
        );
        setActiveModal(null);
        return;
      }
      const nextState = await tauriApi.getRebaseState(currentRepoPath);
      setRebaseState(nextState);
      toast.error(
        t('dialogs.interactiveRebase.toastFailed', { error: res.stderr || res.stdout })
      );
    } catch (e: unknown) {
      toast.error(t('dialogs.interactiveRebase.toastFailed', { error: String(e) }));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-4xl max-h-[84vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {t('dialogs.interactiveRebase.title')}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {t('dialogs.interactiveRebase.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {rebaseState?.inProgress ? (
          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>{t('dialogs.interactiveRebase.inProgressTitle')}</span>
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                {t('dialogs.interactiveRebase.inProgressDesc', {
                  branch: rebaseState.headName ?? 'HEAD',
                  onto: rebaseState.onto ?? '—',
                })}
              </p>
            </div>

            {rebaseState.conflictedFiles.length > 0 && (
              <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/20 space-y-1.5">
                <div className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                  {t('dialogs.interactiveRebase.conflictedList', {
                    count: rebaseState.conflictedFiles.length,
                  })}
                </div>
                <ul className="space-y-0.5 font-mono text-[11px] text-rose-700 dark:text-rose-300">
                  {rebaseState.conflictedFiles.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setViewMode('status');
                  setActiveModal(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <FileText className="w-3.5 h-3.5 text-teal-600" />
                <span>{t('dialogs.interactiveRebase.goFileStatus')}</span>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => void handleRebaseAction('continue')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{t('dialogs.interactiveRebase.continueBtn')}</span>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => void handleRebaseAction('skip')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>{t('dialogs.interactiveRebase.skipBtn')}</span>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => void handleRebaseAction('abort')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('dialogs.interactiveRebase.abortBtn')}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Base Selector */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (baseInput.trim()) void loadPlan(baseInput.trim());
              }}
              className="px-5 py-2.5 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0"
            >
              <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                <span className="text-xs font-medium text-gray-600 dark:text-gray-400 shrink-0">
                  {t('dialogs.interactiveRebase.baseLabel')}:
                </span>
                <input
                  type="text"
                  value={baseInput}
                  onChange={(e) => setBaseInput(e.target.value)}
                  placeholder={t('dialogs.interactiveRebase.baseCustomPlaceholder')}
                  className="flex-1 max-w-xs h-7 px-2.5 text-xs font-mono bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                <button
                  type="submit"
                  disabled={loading || !baseInput.trim()}
                  className="h-7 px-3 rounded-md bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-700 text-xs font-medium text-gray-800 dark:text-gray-200"
                >
                  {t('dialogs.interactiveRebase.loadBtn')}
                </button>
              </div>
              <span className="text-[11px] text-gray-500">
                {t('dialogs.interactiveRebase.orderHint')}
              </span>
            </form>

            {/* Commits Todo List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loading ? (
                <div className="py-16 text-center text-xs text-gray-400">
                  {t('dialogs.interactiveRebase.loading')}
                </div>
              ) : rows.length === 0 ? (
                <div className="py-16 text-center text-xs text-gray-400">
                  {t('dialogs.interactiveRebase.empty')}
                </div>
              ) : (
                rows.map((row, idx) => (
                  <div
                    key={row.commit.id}
                    className={`p-3 rounded-xl border transition-colors space-y-2 ${
                      row.action === 'drop'
                        ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 opacity-65'
                        : 'border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveRow(idx, -1)}
                            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-500 disabled:opacity-30"
                            title={t('dialogs.interactiveRebase.moveUp')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === rows.length - 1}
                            onClick={() => moveRow(idx, 1)}
                            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-500 disabled:opacity-30"
                            title={t('dialogs.interactiveRebase.moveDown')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <select
                          value={row.action}
                          onChange={(e) =>
                            updateRowAction(idx, e.target.value as RebaseTodoAction)
                          }
                          className={`h-7 px-2 rounded-md border text-[11px] font-bold uppercase cursor-pointer focus:outline-none ${ACTION_BADGE_CLASSES[row.action]}`}
                        >
                          <option value="pick">Pick</option>
                          <option value="reword">Reword</option>
                          <option value="squash">Squash</option>
                          <option value="fixup">Fixup</option>
                          <option value="drop">Drop</option>
                        </select>

                        <span className="font-mono text-[11px] text-teal-600 dark:text-teal-400 shrink-0 flex items-center gap-1">
                          <GitCommit className="w-3 h-3" />
                          {row.commit.shortId}
                        </span>

                        <span
                          className={`text-xs font-medium truncate ${
                            row.action === 'drop'
                              ? 'line-through text-gray-400'
                              : 'text-gray-900 dark:text-white'
                          }`}
                        >
                          {row.commit.summary}
                        </span>
                      </div>

                      <span className="text-[11px] text-gray-400 shrink-0">
                        {row.commit.authorName}
                      </span>
                    </div>

                    {row.action === 'reword' && (
                      <textarea
                        rows={2}
                        value={row.newMessage}
                        onChange={(e) => updateRowMessage(idx, e.target.value)}
                        placeholder={t('dialogs.interactiveRebase.rewordPlaceholder')}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-gray-900 border border-blue-300 dark:border-blue-800 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Footer Action Bar */}
            <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs">
                {previewStats.firstKeptInvalid ? (
                  <span className="text-rose-600 dark:text-rose-400 font-medium">
                    {t('dialogs.interactiveRebase.firstSquashError')}
                  </span>
                ) : (
                  <span className="text-gray-600 dark:text-gray-400">
                    {t('dialogs.interactiveRebase.previewSummary', {
                      kept: previewStats.kept,
                      dropped: previewStats.dropped,
                      combined: previewStats.combined,
                    })}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-800"
                >
                  {t('common:actions.cancel')}
                </button>
                <button
                  type="button"
                  disabled={
                    running ||
                    rows.length === 0 ||
                    previewStats.firstKeptInvalid ||
                    previewStats.kept === 0
                  }
                  onClick={() => void handleExecute()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {running
                      ? t('dialogs.interactiveRebase.running')
                      : t('dialogs.interactiveRebase.startBtn')}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
