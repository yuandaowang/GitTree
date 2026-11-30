import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { X, Copy, Check, GitCommit, GitBranch, Tag, ArrowUpRight } from 'lucide-react';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { formatFullDateTime } from '../../../lib/format';
import { Tooltip } from '../../common/Tooltip';
import type { BranchInfo, CommitFileChange, CommitInfo, TagInfo } from '../../../types';

interface CommitDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  commit: CommitInfo | null;
  pointingBranches: BranchInfo[];
  pointingTags: TagInfo[];
  changedFiles: CommitFileChange[];
  onSelectParentCommit: (parentId: string) => void;
}

const IDENTICON_PALETTE = [
  '#0d9488',
  '#2563eb',
  '#7c3aed',
  '#c026d3',
  '#db2777',
  '#d97706',
  '#059669',
  '#4f46e5',
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function AuthorIdenticon({ seed }: { seed: string }) {
  const { color, cells } = useMemo(() => {
    const hash = hashString(seed || 'git');
    const c = IDENTICON_PALETTE[hash % IDENTICON_PALETTE.length];
    const grid: boolean[] = [];
    // 5x5 horizontally symmetric geometric pattern
    for (let row = 0; row < 5; row += 1) {
      const rowBits: boolean[] = [];
      for (let col = 0; col < 3; col += 1) {
        const bitIdx = (row * 3 + col) % 24;
        rowBits.push(((hash >> bitIdx) & 1) === 1);
      }
      grid.push(rowBits[0], rowBits[1], rowBits[2], rowBits[1], rowBits[0]);
    }
    return { color: c, cells: grid };
  }, [seed]);

  return (
    <svg
      viewBox="0 0 5 5"
      className="w-10 h-10 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-1 shrink-0"
      aria-hidden="true"
    >
      {cells.map((filled, idx) =>
        filled ? (
          <rect
            key={idx}
            x={idx % 5}
            y={Math.floor(idx / 5)}
            width={1}
            height={1}
            fill={color}
          />
        ) : null
      )}
    </svg>
  );
}

export function CommitDetailsModal({
  isOpen,
  onClose,
  commit,
  pointingBranches,
  pointingTags,
  changedFiles,
  onSelectParentCommit,
}: CommitDetailsModalProps) {
  const { t } = useTranslation(['repo', 'common']);
  const [copiedField, setCopiedField] = useState<'sha' | 'author' | 'message' | null>(null);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || !commit) return null;

  const fullMessage = (commit.message || commit.summary).trim();
  const hasExtendedBody = fullMessage !== commit.summary.trim();
  const authorDisplay = commit.authorEmail
    ? `${commit.authorName} <${commit.authorEmail}>`
    : commit.authorName;

  const handleCopy = (field: 'sha' | 'author' | 'message', text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedField(field);
    toast.success(t('repo:graph.details.copiedToast'));
    window.setTimeout(() => {
      setCopiedField((curr) => (curr === field ? null : curr));
    }, 1500);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <GitCommit className="w-4 h-4 text-teal-600 shrink-0" />
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
              {t('repo:graph.details.title')}
            </h2>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-bold">
              {commit.shortId}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto text-xs select-text">
          {/* Author Avatar + Commit Summary & Message */}
          <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800">
            <AuthorIdenticon seed={commit.authorEmail || commit.authorName} />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 leading-snug break-words">
                  {commit.summary}
                </h3>
                <Tooltip content={t('repo:graph.details.copyMessageTooltip')}>
                  <button
                    type="button"
                    onClick={() => handleCopy('message', fullMessage)}
                    className="p-1 rounded text-gray-400 hover:text-teal-600 hover:bg-gray-200/60 dark:hover:bg-gray-700 transition-colors shrink-0"
                  >
                    {copiedField === 'message' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </Tooltip>
              </div>

              {hasExtendedBody && (
                <pre className="text-[11px] font-sans text-gray-600 dark:text-gray-300 whitespace-pre-wrap break-words leading-relaxed pt-1 border-t border-gray-200/70 dark:border-gray-700/70">
                  {fullMessage}
                </pre>
              )}
            </div>
          </div>

          {/* SourceTree-aligned Structured Metadata Grid */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800/80 overflow-hidden bg-white dark:bg-gray-900">
            {/* Commit SHA */}
            <MetadataRow label={t('repo:graph.details.commitLabel')}>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="font-mono text-gray-900 dark:text-gray-100 break-all">
                  <span>{commit.id}</span>
                  <span className="ml-1.5 text-teal-600 dark:text-teal-400 font-semibold">
                    [{commit.shortId}]
                  </span>
                </div>
                <Tooltip content={t('repo:graph.details.copyShaTooltip')}>
                  <button
                    type="button"
                    onClick={() => handleCopy('sha', commit.id)}
                    className="p-1 rounded text-gray-400 hover:text-teal-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0"
                  >
                    {copiedField === 'sha' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </Tooltip>
              </div>
            </MetadataRow>

            {/* Parent Commits */}
            <MetadataRow label={t('repo:graph.details.parentLabel')}>
              {commit.parentIds.length === 0 ? (
                <span className="text-gray-400">{t('repo:graph.details.rootCommit')}</span>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {commit.parentIds.map((pid) => {
                    const shortPid = pid.slice(0, 10);
                    return (
                      <Tooltip
                        key={pid}
                        content={t('repo:graph.details.jumpParentTooltip', { sha: shortPid })}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectParentCommit(pid)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/60 font-mono text-[11px] font-medium transition-colors"
                        >
                          <span>{shortPid}</span>
                          <ArrowUpRight className="w-3 h-3 opacity-75" />
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>
              )}
            </MetadataRow>

            {/* Author */}
            <MetadataRow label={t('repo:graph.details.authorLabel')}>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-gray-900 dark:text-gray-100 break-all">
                  {authorDisplay}
                </span>
                <Tooltip content={t('repo:graph.details.copyAuthorTooltip')}>
                  <button
                    type="button"
                    onClick={() => handleCopy('author', authorDisplay)}
                    className="p-1 rounded text-gray-400 hover:text-teal-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0"
                  >
                    {copiedField === 'author' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </Tooltip>
              </div>
            </MetadataRow>

            {/* Date */}
            <MetadataRow label={t('repo:graph.details.dateLabel')}>
              <span className="text-gray-900 dark:text-gray-100 font-mono text-[11px]">
                {formatFullDateTime(commit.timestamp)}
              </span>
            </MetadataRow>

            {/* Branches & Tags */}
            <MetadataRow label={t('repo:graph.details.refsLabel')}>
              {pointingBranches.length === 0 && pointingTags.length === 0 ? (
                <span className="text-gray-400">{t('repo:graph.details.noRefs')}</span>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {pointingBranches.map((b) => (
                    <span
                      key={b.name}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                        b.isCurrent
                          ? 'bg-teal-600 text-white border-teal-600'
                          : b.isRemote
                          ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                          : 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                      }`}
                    >
                      <GitBranch className="w-3 h-3 shrink-0" />
                      {b.isCurrent && <span>{t('repo:graph.details.headPrefix')}</span>}
                      <span>{b.name}</span>
                    </span>
                  ))}
                  {pointingTags.map((tag) => (
                    <span
                      key={tag.name}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                    >
                      <Tag className="w-3 h-3 shrink-0" />
                      <span>{tag.name}</span>
                    </span>
                  ))}
                </div>
              )}
            </MetadataRow>

            {/* Changed Files Summary */}
            <MetadataRow label={t('repo:graph.details.filesLabel')}>
              <span className="text-gray-700 dark:text-gray-300 font-medium">
                {t('repo:graph.changedFiles', { count: changedFiles.length })}
              </span>
            </MetadataRow>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end px-5 py-3 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/30 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 text-xs font-medium"
          >
            {t('common:actions.close')}
          </button>
        </div>
      </div>
    </div>
  );
}

function MetadataRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5 items-start">
      <div className="text-gray-400 dark:text-gray-500 font-medium text-right select-none pt-0.5">
        {label}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
