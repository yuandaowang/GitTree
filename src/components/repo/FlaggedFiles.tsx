import { useEffect, useId, useState } from 'react';
import { ChevronRight, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { tauriApi } from '../../lib/tauri';
import { useRepoStore } from '../../stores/useRepoStore';
import type { IndexFlag, IndexFlags } from '../../types';
import { IndexFlagActions, flagNames } from './IndexFlagActions';

export function FlaggedFiles({ repoPath, open, onToggle }: {
  repoPath: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation(['repo', 'common']);
  const id = useId();
  const files = useRepoStore(s => s.files);
  const [filter, setFilter] = useState<IndexFlag | 'all'>('all');
  const [query, setQuery] = useState('');
  const [report, setReport] = useState<IndexFlags | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => {
    if (!open) {
      setReport(null);
      setError('');
      return;
    }
    let cancelled = false;
    void tauriApi.getIndexFlags(repoPath).then(result => {
      if (!cancelled) {
        setReport(result);
        setError('');
      }
    }, cause => {
      if (!cancelled) {
        setReport(null);
        setError(String(cause));
      }
    });
    return () => { cancelled = true; };
  }, [repoPath, open, files, revision]);

  const needle = query.trim().toLowerCase();
  const matches = report?.files.filter(file =>
    (filter === 'all' || file[filter]) && file.path.toLowerCase().includes(needle)
  ) ?? [];
  const title = t('repo:flaggedFiles.title');
  const total = report?.files.length ?? 0;
  // Size the group from the full list so typing never moves the filter field.
  const height = !open || !total ? '' : total === 1 ? 'h-36' : total === 2 ? 'h-52' : 'h-64';

  return (
    <section aria-label={title} className={`flex max-h-[40%] shrink-0 flex-col border-t border-gray-200 text-xs dark:border-gray-800 ${height}`}>
      <div className="flex h-8 shrink-0 items-center bg-gray-50 px-2 text-gray-700 dark:bg-gray-800/80 dark:text-gray-300">
        <button
          type="button"
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left font-semibold hover:text-teal-700 dark:hover:text-teal-300"
          onClick={onToggle}
          aria-label={title}
          aria-expanded={open}
          aria-controls={id}
          title={t('repo:flaggedFiles.hint')}
        >
          <ChevronRight size={14} className={open ? 'rotate-90' : ''} />
          <span className="truncate">{title}</span>
          {report && !report.sparseCheckout && (
            <span className="rounded-full bg-gray-200 px-1.5 font-mono text-[10px] dark:bg-gray-700">
              {filter === 'all' && !needle ? total : `${matches.length} / ${total}`}
            </span>
          )}
        </button>
        {open && (
          <button type="button" onClick={refresh} title={t('common:actions.refresh')}
            aria-label={t('common:actions.refresh')} className="rounded p-1 hover:bg-gray-200 dark:hover:bg-gray-700">
            <RefreshCw size={13} />
          </button>
        )}
      </div>
      <div id={id} hidden={!open} className="min-h-0 overflow-y-auto">
        {error ? (
          <p role="alert" className="break-words px-3 py-2 text-rose-600 dark:text-rose-400">
            {t('repo:flaggedFiles.failed', { error })}
          </p>
        ) : !report || report.sparseCheckout || !report.files.length ? (
          <p className="px-3 py-2 leading-relaxed text-gray-500 dark:text-gray-400">
            {!report ? t('common:status.loading') : report.sparseCheckout
              ? t('repo:indexFlags.sparse') : t('repo:flaggedFiles.empty')}
          </p>
        ) : (
          <>
            <div className="sticky top-0 z-10 flex gap-1.5 border-b border-gray-100 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
              <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded border border-gray-200 px-2 focus-within:border-teal-500 dark:border-gray-700">
                <Search size={13} className="shrink-0 text-gray-400" />
                <input type="search" className="min-w-0 flex-1 bg-transparent py-1 outline-none text-[11px]"
                  aria-label={t('repo:flaggedFiles.search')} placeholder={t('repo:flaggedFiles.search')}
                  value={query} onChange={event => setQuery(event.target.value)} />
              </label>
              <select aria-label={t('repo:flaggedFiles.filter')} value={filter}
                onChange={event => setFilter(event.target.value as IndexFlag | 'all')}
                className="max-w-[55%] rounded border border-gray-200 bg-white px-1 text-[11px] dark:border-gray-700 dark:bg-gray-900">
                <option value="all">{t('repo:flaggedFiles.all')}</option>
                <option value="skipWorktree">{flagNames.skipWorktree}</option>
                <option value="assumeUnchanged">{flagNames.assumeUnchanged}</option>
              </select>
            </div>
            {matches.length === 0 && (
              <p className="p-3 text-center text-gray-500 dark:text-gray-400">{t('repo:flaggedFiles.noMatch')}</p>
            )}
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {matches.map(file => (
                <li key={file.path} className="space-y-1.5 px-3 py-2">
                  <div className="flex items-start gap-1.5">
                    <bdi className="min-w-0 flex-1 select-text whitespace-pre-wrap break-all font-mono text-[11px]">{file.path}</bdi>
                    {file.path.trim() === file.path && (
                      <button type="button" title={t('repo:fileStatus.contextMenu.openFile')}
                        aria-label={t('repo:fileStatus.contextMenu.openFile')}
                        className="shrink-0 text-gray-500 hover:text-teal-600 dark:text-gray-400 dark:hover:text-teal-300"
                        onClick={() => void tauriApi.openRepoFile(repoPath, file.path).catch(e =>
                          toast.error(t('repo:toast.openFileFailed', { error: String(e) })))}>
                        <ExternalLink size={13} />
                      </button>
                    )}
                  </div>
                  <IndexFlagActions repoPath={repoPath} file={file} onCleared={refresh} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
