import { AlertTriangle, ChevronDown, Copy, RotateCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { copyText } from '../../lib/clipboard';
import { isRepositoryIssue, safeDirectoryCommand } from '../../lib/scanIssues';
import type { ScanIssue } from '../../types';

interface IssueProps {
  issue: ScanIssue;
  busy?: boolean;
  onRetry?: (issue: ScanIssue) => void;
}

export function ScanIssueDetail({ issue, busy, onRetry }: IssueProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const command = safeDirectoryCommand(issue.safeDirectory);
  const copy = (text: string, message: string) => {
    void copyText(text).then(
      () => toast.success(message),
      () => toast.error(t('common:actions.copyFailed'))
    );
  };

  return (
    <div className="space-y-1.5 px-3 py-2.5 text-xs text-gray-700 dark:text-gray-200">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <bdi className="min-w-0 flex-1 break-all font-mono select-text">{issue.path}</bdi>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-gray-500 hover:text-teal-700 dark:text-gray-400 dark:hover:text-teal-300"
          onClick={() => copy(issue.path, t('dashboard:toast.pathCopied'))}
        >
          <Copy size={13} />
          {t('dashboard:card.menu.copyPath')}
        </button>
        {onRetry && (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 disabled:opacity-50"
            disabled={busy}
            onClick={() => onRetry(issue)}
          >
            <RotateCw size={13} />
            {t('dashboard:scanIssues.retry')}
          </button>
        )}
      </div>
      <p>{t(`dashboard:scanIssues.${issue.reason}` as const)}</p>
      {issue.reason === 'ownership' && (
        <details>
          <summary className="cursor-pointer font-medium text-teal-700 dark:text-teal-400">
            {t('dashboard:scanIssues.howToFix')}
          </summary>
          <p className="mt-1.5 leading-relaxed">{t('dashboard:scanIssues.ownershipHelp')}</p>
          {command && (
            <>
              <p className="mt-1.5">{t('dashboard:scanIssues.shellHint')}</p>
              <div className="mt-1 flex items-center gap-2 rounded-md bg-gray-100 px-2 py-1.5 dark:bg-gray-950">
                <code dir="ltr" className="min-w-0 flex-1 select-text whitespace-pre-wrap break-all">{command}</code>
                <button
                  type="button"
                  className="shrink-0 font-medium text-teal-700 dark:text-teal-400"
                  onClick={() => copy(command, t('common:actions.copied'))}
                >
                  {t('dashboard:scanIssues.copyCommand')}
                </button>
              </div>
            </>
          )}
        </details>
      )}
    </div>
  );
}

interface ScanIssuesProps {
  issues: ScanIssue[];
  busy: boolean;
  onRetry: (issue: ScanIssue) => void;
  expanded?: boolean;
}

export function ScanIssues({ issues, busy, onRetry, expanded }: ScanIssuesProps) {
  const { t } = useTranslation('dashboard');
  if (!issues.length) return null;

  const repos = issues.filter(isRepositoryIssue).length;
  const folders = issues.length - repos;
  return (
    <details
      open={expanded}
      className="group/issues overflow-hidden rounded-lg border border-amber-200 dark:border-amber-900"
    >
      <summary className="flex cursor-pointer items-center gap-2 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertTriangle size={15} className="shrink-0" />
        <span className="flex flex-1 flex-wrap gap-x-3" aria-live="polite">
          {repos > 0 && <span>{t('scanIssues.repositories', { count: repos })}</span>}
          {folders > 0 && <span>{t('scanIssues.folders', { count: folders })}</span>}
        </span>
        <span className="group-open/issues:hidden">{t('scanIssues.show')}</span>
        <span className="hidden group-open/issues:inline">{t('scanIssues.hide')}</span>
        <ChevronDown size={14} className="group-open/issues:rotate-180" />
      </summary>
      <div className="max-h-60 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
        {issues.map((issue) => (
          <ScanIssueDetail
            key={issue.reason + ':' + issue.path}
            issue={issue}
            busy={busy}
            onRetry={onRetry}
          />
        ))}
      </div>
    </details>
  );
}
