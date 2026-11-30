import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  RotateCcw,
  X,
  GitBranch,
  GitCommit,
  AlertTriangle,
  RefreshCw,
  FileCode2,
  GitPullRequest,
  Undo2,
} from 'lucide-react';
import { findQuickUndoCandidate, useRepoStore } from '../../../stores/useRepoStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { tauriApi } from '../../../lib/tauri';
import { formatDateTime, formatRelativeTime } from '../../../lib/format';
import { DiffViewer } from '../DiffViewer';
import type { CommitFileChange, DiffFile, ReflogEntry } from '../../../types';

export function ReflogModal() {
  const { t } = useTranslation('repo');
  const {
    activeModal,
    setActiveModal,
    currentRepoPath,
    createBranch,
    cherryPickCommit,
    resetToCommit,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      currentRepoPath: s.currentRepoPath,
      createBranch: s.createBranch,
      cherryPickCommit: s.cherryPickCommit,
      resetToCommit: s.resetToCommit,
    }))
  );

  const [entries, setEntries] = useState<ReflogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterDangerous, setFilterDangerous] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<ReflogEntry | null>(null);
  const [snapshotFiles, setSnapshotFiles] = useState<CommitFileChange[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [snapshotDiff, setSnapshotDiff] = useState<DiffFile | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [rescueBranchName, setRescueBranchName] = useState('');

  const isOpen = activeModal === 'reflog';
  useEscapeKey(isOpen, () => setActiveModal(null));

  const loadReflog = useCallback(async () => {
    if (!currentRepoPath) return;
    setLoading(true);
    try {
      const list = await tauriApi.getReflog(currentRepoPath, 120);
      setEntries(list);
      if (list.length > 0) {
        setSelectedEntry((prev) =>
          prev && list.some((e) => e.selector === prev.selector) ? prev : list[0]
        );
      } else {
        setSelectedEntry(null);
      }
    } catch (e: unknown) {
      toast.error(t('toast.reflogLoadFailed', { error: String(e) }));
    } finally {
      setLoading(false);
    }
  }, [currentRepoPath, t]);

  useEffect(() => {
    if (!isOpen) return;
    setFilterDangerous(false);
    void loadReflog();
  }, [isOpen, loadReflog]);

  useEffect(() => {
    if (!isOpen || !currentRepoPath || !selectedEntry) {
      setSnapshotFiles([]);
      setSelectedFilePath(null);
      setSnapshotDiff(null);
      return;
    }

    setRescueBranchName(`rescue/${selectedEntry.shortId}`);
    let cancelled = false;
    setLoadingDiff(true);
    void tauriApi
      .getCommitFiles(currentRepoPath, selectedEntry.commitId)
      .then((files) => {
        if (cancelled) return;
        setSnapshotFiles(files);
        if (files.length > 0) {
          setSelectedFilePath(files[0].path);
          return tauriApi.getCommitFileDiff(
            currentRepoPath,
            selectedEntry.commitId,
            files[0].path
          );
        }
        setSelectedFilePath(null);
        setSnapshotDiff(null);
        return null;
      })
      .then((diff) => {
        if (!cancelled && diff) {
          setSnapshotDiff(diff);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSnapshotFiles([]);
          setSnapshotDiff(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, currentRepoPath, selectedEntry]);

  const handleSelectFile = async (filePath: string) => {
    if (!currentRepoPath || !selectedEntry) return;
    setSelectedFilePath(filePath);
    setLoadingDiff(true);
    try {
      const diff = await tauriApi.getCommitFileDiff(
        currentRepoPath,
        selectedEntry.commitId,
        filePath
      );
      setSnapshotDiff(diff);
    } catch (e: unknown) {
      toast.error(t('toast.loadCommitDiffFailed', { error: String(e) }));
    } finally {
      setLoadingDiff(false);
    }
  };

  const dangerousCount = useMemo(
    () => entries.filter((e) => e.isDangerous).length,
    [entries]
  );

  const visibleEntries = useMemo(
    () => (filterDangerous ? entries.filter((e) => e.isDangerous) : entries),
    [entries, filterDangerous]
  );

  // Detect if the very latest action was a dangerous operation (reset / rebase / amend)
  // whose pre-operation state lives at HEAD@{1}.
  const undoCandidate = useMemo(() => findQuickUndoCandidate(entries), [entries]);

  if (!isOpen) return null;

  const handleRescueBranch = async (commitId: string, suggestedName: string) => {
    const cleanName = suggestedName.trim();
    if (!cleanName) return;
    const ok = await createBranch(cleanName, true, commitId);
    if (ok) {
      setActiveModal(null);
    }
  };

  const handleCherryPick = async (entry: ReflogEntry) => {
    const ok = await confirmDialog({
      title: t('dialogs.reflog.cherryPickBtn'),
      message: t('dialogs.reflog.confirmCherryPick', { sha: entry.shortId }),
    });
    if (!ok) return;
    const done = await cherryPickCommit(entry.commitId);
    if (done) {
      void loadReflog();
    }
  };

  const handleResetMixed = async (entry: ReflogEntry) => {
    const ok = await confirmDialog({
      title: t('dialogs.reflog.resetMixedBtn'),
      message: t('dialogs.reflog.confirmResetMixed', {
        sha: entry.shortId,
        selector: entry.selector,
      }),
      danger: true,
    });
    if (!ok) return;
    const done = await resetToCommit(entry.commitId, 'mixed');
    if (done) {
      setActiveModal(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-5xl h-[82vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <RotateCcw className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {t('dialogs.reflog.title')}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {t('dialogs.reflog.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadReflog()}
              disabled={loading}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-teal-600' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Quick-Undo Banner */}
        {undoCandidate && (
          <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <div>
                <span className="font-semibold">
                  {t('dialogs.reflog.undoBannerTitle', { action: undoCandidate.latest.action })}
                </span>{' '}
                <span className="text-amber-700 dark:text-amber-300">
                  {t('dialogs.reflog.undoBannerDesc', {
                    sha: undoCandidate.previous.shortId,
                    selector: undoCandidate.previous.selector,
                  })}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleResetMixed(undoCandidate.previous)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold"
              >
                <Undo2 className="w-3 h-3" />
                <span>
                  {t('dialogs.reflog.undoResetCurrentBtn', {
                    sha: undoCandidate.previous.shortId,
                  })}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleRescueBranch(
                    undoCandidate.previous.commitId,
                    `rescue/${undoCandidate.previous.shortId}`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold"
              >
                <GitBranch className="w-3 h-3" />
                <span>
                  {t('dialogs.reflog.undoBannerAction', { sha: undoCandidate.previous.shortId })}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Main Split Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Timeline */}
          <div className="w-80 sm:w-96 border-r border-gray-200 dark:border-gray-800 flex flex-col shrink-0 bg-gray-50/40 dark:bg-gray-950/30">
            <div className="p-2.5 border-b border-gray-200 dark:border-gray-800 flex items-center gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setFilterDangerous(false)}
                className={`flex-1 py-1 rounded font-medium transition-colors ${
                  !filterDangerous
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                {t('dialogs.reflog.filterAll', { count: entries.length })}
              </button>
              <button
                type="button"
                onClick={() => setFilterDangerous(true)}
                className={`flex-1 py-1 rounded font-medium transition-colors ${
                  filterDangerous
                    ? 'bg-white dark:bg-gray-900 text-amber-700 dark:text-amber-300 shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                {t('dialogs.reflog.filterDangerous', { count: dangerousCount })}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800/60">
              {loading && entries.length === 0 ? (
                <div className="py-12 text-center text-xs text-gray-400">
                  {t('dialogs.reflog.loading')}
                </div>
              ) : visibleEntries.length === 0 ? (
                <div className="py-12 text-center text-xs text-gray-400">
                  {t('dialogs.reflog.empty')}
                </div>
              ) : (
                visibleEntries.map((entry) => {
                  const isActive = selectedEntry?.selector === entry.selector;
                  return (
                    <button
                      key={entry.selector}
                      type="button"
                      onClick={() => setSelectedEntry(entry)}
                      className={`w-full text-left px-3 py-2.5 transition-colors space-y-1 ${
                        isActive
                          ? 'bg-teal-50 dark:bg-teal-950/50 border-l-2 border-teal-600'
                          : 'hover:bg-gray-100/70 dark:hover:bg-gray-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-gray-200/80 dark:bg-gray-800 text-gray-700 dark:text-gray-300 shrink-0">
                            {entry.selector}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.2 rounded truncate ${
                              entry.isDangerous
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : 'bg-teal-100/70 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                            }`}
                          >
                            {entry.action}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-gray-400 shrink-0">
                          {entry.shortId}
                        </span>
                      </div>

                      <div className="text-xs text-gray-800 dark:text-gray-200 truncate">
                        {entry.message}
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-gray-400">
                        <span className="truncate">{entry.authorName}</span>
                        <span title={formatDateTime(entry.timestamp)}>
                          {formatRelativeTime(new Date(entry.timestamp * 1000).toISOString())}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Snapshot Inspector & Rescue Controls */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {!selectedEntry ? (
              <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
                <GitCommit className="w-8 h-8 opacity-40" />
                <p className="text-xs">{t('dialogs.reflog.selectPrompt')}</p>
              </div>
            ) : (
              <>
                {/* Rescue Action Bar */}
                <div className="p-3 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={rescueBranchName}
                      onChange={(e) => setRescueBranchName(e.target.value)}
                      placeholder={t('dialogs.reflog.rescueBranchLabel')}
                      className="h-7 px-2 text-xs font-mono bg-white dark:bg-gray-950 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500 w-44"
                    />
                    <button
                      type="button"
                      disabled={!rescueBranchName.trim()}
                      onClick={() =>
                        void handleRescueBranch(selectedEntry.commitId, rescueBranchName)
                      }
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold disabled:opacity-50"
                    >
                      <GitBranch className="w-3 h-3" />
                      <span>{t('dialogs.reflog.rescueBranchBtn')}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCherryPick(selectedEntry)}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-[11px] font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                    >
                      <GitPullRequest className="w-3 h-3 text-teal-600" />
                      <span>{t('dialogs.reflog.cherryPickBtn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResetMixed(selectedEntry)}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t('dialogs.reflog.resetMixedBtn')}</span>
                    </button>
                  </div>
                </div>

                {/* Files + Diff Preview */}
                <div className="flex-1 flex min-h-0 overflow-hidden">
                  <div className="w-56 border-r border-gray-200 dark:border-gray-800 overflow-y-auto p-2 space-y-0.5 shrink-0">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      {t('dialogs.reflog.changedFiles', { count: snapshotFiles.length })}
                    </div>
                    {snapshotFiles.length === 0 ? (
                      <div className="px-2 py-4 text-[11px] text-gray-400">
                        {t('dialogs.reflog.noFiles')}
                      </div>
                    ) : (
                      snapshotFiles.map((f) => (
                        <button
                          key={f.path}
                          type="button"
                          onClick={() => void handleSelectFile(f.path)}
                          className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-[11px] font-mono truncate ${
                            selectedFilePath === f.path
                              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 font-semibold'
                              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60'
                          }`}
                          title={f.path}
                        >
                          <FileCode2 className="w-3 h-3 shrink-0 text-teal-600" />
                          <span className="truncate">{f.path}</span>
                        </button>
                      ))
                    )}
                  </div>

                  <div className="flex-1 flex min-w-0 overflow-hidden">
                    <DiffViewer
                      diffOverride={snapshotDiff}
                      filePathOverride={selectedFilePath}
                      badgeOverride={t('dialogs.reflog.snapshotBadge', {
                        sha: selectedEntry.shortId,
                      })}
                      loadingOverride={loadingDiff}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
