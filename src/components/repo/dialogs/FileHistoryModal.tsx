import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { History, X, User, Calendar, RefreshCw } from 'lucide-react';
import type { CommitInfo, DiffFile } from '../../../types';
import { tauriApi } from '../../../lib/tauri';
import { formatDateTime } from '../../../lib/format';
import { DiffViewer } from '../DiffViewer';
import { SplitResizer, usePersistentSplit } from '../SplitResizer';
import { useEscapeKey } from '../../../hooks/useEscapeKey';

interface FileHistoryModalProps {
  repoPath: string | null;
  filePath: string | null;
  onClose: () => void;
}

export function FileHistoryModal({ repoPath, filePath, onClose }: FileHistoryModalProps) {
  const { t } = useTranslation('repo');
  const [commits, setCommits] = useState<CommitInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCommitId, setSelectedCommitId] = useState<string | null>(null);
  const [diffFile, setDiffFile] = useState<DiffFile | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const {
    size: leftWidth,
    setSize: setLeftWidth,
    reset: resetLeftWidth,
  } = usePersistentSplit({
    storageKey: 'gittree.split.fileHistoryLeftWidth',
    defaultSize: 384,
    minSize: 240,
    maxSize: 640,
  });

  useEscapeKey(Boolean(repoPath && filePath), onClose);

  useEffect(() => {
    if (!repoPath || !filePath) return;
    let cancelled = false;
    setLoading(true);
    setCommits([]);
    setSelectedCommitId(null);
    setDiffFile(null);

    void tauriApi
      .getFileHistory(repoPath, filePath, 100)
      .then((list) => {
        if (cancelled) return;
        setCommits(list);
        if (list.length > 0) {
          setSelectedCommitId(list[0].id);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          toast.error(t('toast.loadFileHistoryFailed', { error: String(e) }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [repoPath, filePath, t]);

  useEffect(() => {
    if (!repoPath || !filePath || !selectedCommitId) {
      setDiffFile(null);
      return;
    }
    const targetCommit = commits.find((c) => c.id === selectedCommitId);
    const effectiveFilePath = targetCommit?.filePathAtCommit || filePath;
    let cancelled = false;
    setLoadingDiff(true);

    void tauriApi
      .getCommitFileDiff(repoPath, selectedCommitId, effectiveFilePath, false)
      .then((diff) => {
        if (!cancelled) setDiffFile(diff);
      })
      .catch(() => {
        if (!cancelled) setDiffFile(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });

    return () => {
      cancelled = true;
    };
  }, [repoPath, filePath, selectedCommitId, commits]);

  if (!filePath || !repoPath) return null;

  const selectedCommit = commits.find((c) => c.id === selectedCommitId) ?? null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-5xl h-[80vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <History className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 shrink-0">
              {t('dialogs.fileHistory.title')}
            </h2>
            <span className="text-xs font-mono text-gray-500 dark:text-gray-400 truncate bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded">
              {filePath}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {!loading && (
              <span className="text-[11px] font-mono text-gray-400">
                {t('dialogs.fileHistory.commitCount', { count: commits.length })}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* Left: Commit List */}
          <div
            style={{ width: `${leftWidth}px` }}
            className="overflow-y-auto p-2 space-y-1 shrink-0"
          >
            {loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-400">
                <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
                <span>{t('dialogs.fileHistory.loading')}</span>
              </div>
            ) : commits.length === 0 ? (
              <div className="py-12 text-center text-xs text-gray-400">
                {t('dialogs.fileHistory.empty')}
              </div>
            ) : (
              commits.map((commit) => {
                const isSelected = commit.id === selectedCommitId;
                return (
                  <button
                    key={commit.id}
                    type="button"
                    onClick={() => setSelectedCommitId(commit.id)}
                    className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors space-y-1 ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-950 dark:text-teal-100'
                        : 'bg-white dark:bg-gray-800/70 border-gray-100 dark:border-gray-800 text-gray-700 dark:text-gray-300 hover:border-gray-300 dark:hover:border-gray-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold leading-snug line-clamp-2">
                        {commit.summary}
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-teal-600 dark:text-teal-400 font-bold shrink-0">
                        {commit.shortId}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500">
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="w-3 h-3 shrink-0" />
                        <span className="truncate">{commit.authorName}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[10px]">
                        <Calendar className="w-3 h-3 shrink-0" />
                        <span>{formatDateTime(commit.timestamp)}</span>
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <SplitResizer
            orientation="vertical"
            onDragDelta={(delta) => setLeftWidth((w) => w + delta)}
            onReset={resetLeftWidth}
          />

          {/* Right: File Diff at Selected Commit */}
          {selectedCommit ? (
            <DiffViewer
              diffOverride={diffFile}
              filePathOverride={filePath}
              badgeOverride={t('graph.commitBadge', { sha: selectedCommit.shortId })}
              loadingOverride={loadingDiff}
              onLoadFull={() => {
                const diffPath = selectedCommit.filePathAtCommit || filePath;
                void tauriApi
                  .getCommitFileDiff(repoPath, selectedCommit.id, diffPath, true)
                  .then(setDiffFile);
              }}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-gray-400">
              {t('dialogs.fileHistory.selectPrompt')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
