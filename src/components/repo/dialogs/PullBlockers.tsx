import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { tauriApi } from '../../../lib/tauri';
import { useRepoStore } from '../../../stores/useRepoStore';
import type { IndexFlag, PullBlockage } from '../../../types';
import { IndexFlagActions } from '../IndexFlagActions';

export function PullBlockers({ repoPath, blockage, onChange, review }: {
  repoPath: string;
  blockage: PullBlockage;
  onChange: (next: PullBlockage) => void;
  review: (path: string) => void;
}) {
  const { t } = useTranslation('repo');
  const changes = useRepoStore((state) => state.files);
  const hidden = blockage.files.some(file => file.flags);
  const cleared = (path: string, flag: IndexFlag) => {
    const files = blockage.files.map(file => {
      if (file.path !== path || !file.flags) return file;
      const flags = { ...file.flags, [flag]: false };
      return { ...file, flags: flags.skipWorktree || flags.assumeUnchanged ? flags : null };
    });
    onChange({ ...blockage, files });
  };

  return (
    <section className="rounded-lg border border-amber-200 dark:border-amber-900 overflow-hidden">
      <div className="bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 px-3 py-2.5">
        <div role="alert" className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle size={15} />
          {t('pullRecovery.blocked', { count: blockage.files.length })}
        </div>
        {blockage.sparseCheckout ? (
          <p className="mt-1 leading-relaxed">{t('indexFlags.sparse')}</p>
        ) : hidden && (
          <p className="mt-1 leading-relaxed">{t('pullRecovery.hidden')}</p>
        )}
      </div>
      <ul className="max-h-48 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
        {blockage.files.map(file => {
          const canDiff = !file.flags && changes.some(change => change.path === file.path);
          return (
            <li key={file.path} className="space-y-1.5 px-3 py-2.5">
              <div className="flex items-start gap-3">
                <bdi className="min-w-0 flex-1 break-all whitespace-pre-wrap select-text font-mono">{file.path}</bdi>
                {canDiff ? (
                  <button type="button" className="font-medium text-teal-700 dark:text-teal-400"
                    onClick={() => review(file.path)}>{t('pullRecovery.diff')}</button>
                ) : file.path.trim() === file.path && (
                  <button type="button" className="font-medium text-teal-700 dark:text-teal-400"
                    onClick={() => void tauriApi.openRepoFile(repoPath, file.path).catch(error =>
                      toast.error(t('toast.openFileFailed', { error: String(error) })))}>
                    {t('pullRecovery.open')}
                  </button>
                )}
              </div>
              {file.untracked && <p className="text-gray-500 dark:text-gray-400">{t('pullRecovery.untracked')}</p>}
              {file.replacesSymlink && <p>{t('pullRecovery.replacesLink')}</p>}
              {file.incomingDeletion && <p className="text-rose-700 dark:text-rose-400">{t('pullRecovery.deleted')}</p>}
              {file.flags && <IndexFlagActions
                repoPath={repoPath}
                file={file.flags}
                onCleared={(flag) => cleared(file.path, flag)}
              />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
