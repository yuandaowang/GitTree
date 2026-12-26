import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  GitCompare,
  X,
  ArrowLeftRight,
  FileCode2,
  Copy,
  Check,
  RefreshCw,
  FileText,
} from 'lucide-react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { tauriApi } from '../../../lib/tauri';
import { DiffViewer } from '../DiffViewer';
import { formatDateTime } from '../../../lib/format';
import type { CommitInfo, DiffFile, RepoCompareSummary } from '../../../types';

type ChangelogBucketKey =
  | 'features'
  | 'fixes'
  | 'performance'
  | 'refactor'
  | 'docs'
  | 'chore'
  | 'other';

function classifyCommit(summary: string): { bucket: ChangelogBucketKey; cleaned: string } {
  const match = summary.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/);
  if (!match) {
    return { bucket: 'other', cleaned: summary };
  }
  const type = match[1].toLowerCase();
  const scope = match[2];
  const desc = match[3];
  const cleaned = scope ? `**${scope}**: ${desc}` : desc;

  if (type === 'feat') return { bucket: 'features', cleaned };
  if (type === 'fix') return { bucket: 'fixes', cleaned };
  if (type === 'perf') return { bucket: 'performance', cleaned };
  if (type === 'refactor') return { bucket: 'refactor', cleaned };
  if (type === 'docs') return { bucket: 'docs', cleaned };
  if (type === 'chore' || type === 'build' || type === 'ci' || type === 'style' || type === 'test') {
    return { bucket: 'chore', cleaned };
  }
  return { bucket: 'other', cleaned: summary };
}

export function CompareModal() {
  const { t } = useTranslation('repo');
  const {
    activeModal,
    setActiveModal,
    currentRepoPath,
    branches,
    tags,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      currentRepoPath: s.currentRepoPath,
      branches: s.branches,
      tags: s.tags,
    }))
  );

  const isOpen = activeModal === 'compare';
  const comparison = useRepoStore((s) => s.resetComparison);
  const close = () => setActiveModal(comparison ? 'remoteReset' : null);
  useEscapeKey(isOpen, close);

  const refOptions = useMemo(() => {
    const opts: string[] = ['HEAD'];
    for (const b of branches) {
      if (!opts.includes(b.name)) opts.push(b.name);
    }
    for (const tag of tags) {
      if (!opts.includes(tag.name)) opts.push(tag.name);
    }
    return opts;
  }, [branches, tags]);

  const defaultBase = useMemo(() => {
    if (comparison) return comparison.base;
    if (tags.length > 0) return tags[0].name;
    const main = branches.find((b) => !b.isRemote && (b.name === 'main' || b.name === 'master'));
    if (main) return main.name;
    return 'HEAD~1';
  }, [branches, tags, comparison]);

  const defaultHead = useMemo(() => {
    if (comparison) return comparison.head;
    const curr = branches.find((b) => !b.isRemote && b.isCurrent);
    return curr?.name ?? 'HEAD';
  }, [branches, comparison]);

  const [baseRef, setBaseRef] = useState(defaultBase);
  const [headRef, setHeadRef] = useState(defaultHead);
  const [summary, setSummary] = useState<RepoCompareSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<'diff' | 'changelog'>('diff');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileDiff, setFileDiff] = useState<DiffFile | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [includeSha, setIncludeSha] = useState(true);
  const [includeAuthor, setIncludeAuthor] = useState(false);
  const [copied, setCopied] = useState(false);

  const runCompare = useCallback(
    async (base: string, head: string) => {
      if (!currentRepoPath || !base.trim() || !head.trim()) return;
      setLoading(true);
      setSelectedFile(null);
      setFileDiff(null);
      try {
        const res = await tauriApi.compareRefs(currentRepoPath, base.trim(), head.trim());
        setSummary(res);
        if (res.files.length > 0) {
          const firstPath = res.files[0].path;
          setSelectedFile(firstPath);
          setLoadingDiff(true);
          try {
            const diff = await tauriApi.getCompareFileDiff(
              currentRepoPath,
              base.trim(),
              head.trim(),
              firstPath
            );
            setFileDiff(diff);
          } finally {
            setLoadingDiff(false);
          }
        }
      } catch (e: unknown) {
        toast.error(t('toast.compareFailed', { error: String(e) }));
      } finally {
        setLoading(false);
      }
    },
    [currentRepoPath, t]
  );

  useEffect(() => {
    if (!isOpen) return;
    setBaseRef(defaultBase);
    setHeadRef(defaultHead);
    setSubTab(comparison?.showCommits ? 'changelog' : 'diff');
    void runCompare(defaultBase, defaultHead);
  }, [isOpen, defaultBase, defaultHead, runCompare, comparison]);

  const selectFileDiff = async (filePath: string, allowLarge = false) => {
    if (!currentRepoPath || !summary) return;
    setSelectedFile(filePath);
    setLoadingDiff(true);
    try {
      const diff = await tauriApi.getCompareFileDiff(
        currentRepoPath,
        summary.baseRef,
        summary.headRef,
        filePath,
        allowLarge
      );
      setFileDiff(diff);
    } catch (e: unknown) {
      toast.error(t('toast.loadCommitDiffFailed', { error: String(e) }));
    } finally {
      setLoadingDiff(false);
    }
  };

  const changelogMarkdown = useMemo(() => {
    if (!summary) return '';
    const buckets: Record<ChangelogBucketKey, CommitInfo[]> = {
      features: [],
      fixes: [],
      performance: [],
      refactor: [],
      docs: [],
      chore: [],
      other: [],
    };
    for (const c of summary.commits) {
      const { bucket } = classifyCommit(c.summary);
      buckets[bucket].push(c);
    }

    const order: ChangelogBucketKey[] = [
      'features',
      'fixes',
      'performance',
      'refactor',
      'docs',
      'chore',
      'other',
    ];

    const lines: string[] = [
      `## Changelog (${summary.baseRef} → ${summary.headRef})`,
      '',
    ];

    for (const key of order) {
      const list = buckets[key];
      if (list.length === 0) continue;
      lines.push(`### ${t(`dialogs.compare.sections.${key}`)}`);
      for (const c of list) {
        const { cleaned } = classifyCommit(c.summary);
        const meta: string[] = [];
        if (includeSha) meta.push(`\`${c.shortId}\``);
        if (includeAuthor) meta.push(`@${c.authorName}`);
        const suffix = meta.length > 0 ? ` (${meta.join(' · ')})` : '';
        lines.push(`- ${cleaned}${suffix}`);
      }
      lines.push('');
    }
    return lines.join('\n').trim();
  }, [summary, includeSha, includeAuthor, t]);

  if (!isOpen) return null;

  const handleSwap = () => {
    const nextBase = headRef;
    const nextHead = baseRef;
    setBaseRef(nextBase);
    setHeadRef(nextHead);
    void runCompare(nextBase, nextHead);
  };

  const handleCopyChangelog = async () => {
    if (!changelogMarkdown) return;
    try {
      await navigator.clipboard.writeText(changelogMarkdown);
      setCopied(true);
      toast.success(t('dialogs.compare.copiedToast'));
      window.setTimeout(() => setCopied(false), 1800);
    } catch (e: unknown) {
      toast.error(String(e));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={close}
    >
      <div
        className="w-full max-w-5xl h-[84vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <GitCompare className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {t('dialogs.compare.title')}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {t('dialogs.compare.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Ref Selector Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runCompare(baseRef, headRef);
          }}
          className="px-5 py-2.5 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 flex flex-wrap items-end gap-2 shrink-0"
        >
          <datalist id="compare-ref-options">
            {refOptions.map((refName) => (
              <option key={refName} value={refName} />
            ))}
          </datalist>

          <div className="flex-1 min-w-[180px]">
            <label className="block text-[10px] font-semibold text-gray-500 mb-0.5">
              {t('dialogs.compare.baseLabel')}
            </label>
            <input
              type="text"
              list="compare-ref-options"
              value={baseRef}
              onChange={(e) => setBaseRef(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <button
            type="button"
            onClick={handleSwap}
            title={t('dialogs.compare.swapTooltip')}
            className="h-8 px-2.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:text-teal-600"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>

          <div className="flex-1 min-w-[180px]">
            <label className="block text-[10px] font-semibold text-gray-500 mb-0.5">
              {t('dialogs.compare.headLabel')}
            </label>
            <input
              type="text"
              list="compare-ref-options"
              value={headRef}
              onChange={(e) => setHeadRef(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !baseRef.trim() || !headRef.trim()}
            className="h-8 px-4 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            {t('dialogs.compare.compareBtn')}
          </button>
        </form>

        {/* Tabs & Stats Strip */}
        {summary && (
          <div className="px-5 py-2 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-0.5 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setSubTab('diff')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  subTab === 'diff'
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                {t('dialogs.compare.tabDiff', { count: summary.files.length })}
              </button>
              <button
                type="button"
                onClick={() => setSubTab('changelog')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  subTab === 'changelog'
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                {t('dialogs.compare.tabChangelog', { count: summary.commits.length })}
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="text-gray-500">
                {summary.baseShortId} → {summary.headShortId}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                +{summary.addedLines}
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                -{summary.deletedLines}
              </span>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-gray-400 gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
              <span className="text-xs">{t('dialogs.compare.loading')}</span>
            </div>
          ) : !summary ? null : subTab === 'diff' ? (
            <div className="flex-1 flex min-h-0 overflow-hidden">
              <div className="w-64 border-r border-gray-200 dark:border-gray-800 overflow-y-auto p-2 space-y-0.5 shrink-0">
                {summary.files.length === 0 ? (
                  <div className="py-10 px-3 text-center text-xs text-gray-400">
                    {t('dialogs.compare.noFiles')}
                  </div>
                ) : (
                  summary.files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => void selectFileDiff(f.path)}
                      className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-[11px] font-mono truncate ${
                        selectedFile === f.path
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
                  diffOverride={fileDiff}
                  filePathOverride={selectedFile}
                  badgeOverride={t('dialogs.compare.compareBadge', {
                    base: summary.baseShortId,
                    head: summary.headShortId,
                  })}
                  loadingOverride={loadingDiff}
                  onLoadFull={() => {
                    if (selectedFile) {
                      void selectFileDiff(selectedFile, true);
                    }
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0 overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-gray-200 dark:divide-gray-800">
              {/* Commits List */}
              <div className="overflow-y-auto p-4 space-y-2">
                {summary.commitsTruncated && (
                  <div className="text-[11px] px-2.5 py-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                    {t('dialogs.compare.commitsTruncated')}
                  </div>
                )}
                {summary.commits.length === 0 ? (
                  <div className="py-12 text-center text-xs text-gray-400">
                    {t('dialogs.compare.noCommits', {
                      base: summary.baseRef,
                      head: summary.headRef,
                    })}
                  </div>
                ) : (
                  summary.commits.map((c) => (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/30 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                          {c.summary}
                        </span>
                        <span className="text-[10px] font-mono text-teal-600 dark:text-teal-400 shrink-0">
                          {c.shortId}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-gray-400">
                        <span>{c.authorName}</span>
                        <span>{formatDateTime(c.timestamp)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Markdown Changelog Generator */}
              <div className="flex flex-col min-h-0 overflow-hidden p-4 gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-3 text-xs text-gray-600 dark:text-gray-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSha}
                        onChange={(e) => setIncludeSha(e.target.checked)}
                        className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>{t('dialogs.compare.includeSha')}</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeAuthor}
                        onChange={(e) => setIncludeAuthor(e.target.checked)}
                        className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>{t('dialogs.compare.includeAuthor')}</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyChangelog()}
                    disabled={!changelogMarkdown}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{t('dialogs.compare.copyMarkdown')}</span>
                  </button>
                </div>

                <div className="flex-1 overflow-auto rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-950 text-gray-200 p-3 font-mono text-xs whitespace-pre-wrap select-text">
                  {summary.commits.length === 0 ? (
                    <span className="text-gray-500 inline-flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      {t('dialogs.compare.noCommits', {
                        base: summary.baseRef,
                        head: summary.headRef,
                      })}
                    </span>
                  ) : (
                    changelogMarkdown
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
