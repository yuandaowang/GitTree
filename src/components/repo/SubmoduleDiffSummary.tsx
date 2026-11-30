import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ArrowRight, FolderGit2 } from 'lucide-react';
import type { SubmoduleInfo } from '../../types';
import { tauriApi } from '../../lib/tauri';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

interface SubmoduleDiffSummaryProps {
  repoPath: string;
  path: string;
  staged: boolean;
}

/** A submodule diff is a pointer move, so show the two commits instead of text hunks. */
export function SubmoduleDiffSummary({ repoPath, path, staged }: SubmoduleDiffSummaryProps) {
  const { t } = useTranslation('repo');
  const openSubmoduleTab = useWorkspaceStore((s) => s.openSubmoduleTab);
  const [module, setModule] = useState<SubmoduleInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void tauriApi
      .getSubmodules(repoPath)
      .then((list) => {
        if (!cancelled) setModule(list.find((item) => item.path === path) ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, path]);

  const from = staged ? module?.headId : module?.indexId;
  const to = staged ? module?.indexId : module?.workdirId;
  const fromLabel = staged ? t('diff.submoduleHead') : t('diff.submoduleIndex');
  const toLabel = staged ? t('diff.submoduleIndex') : t('diff.submoduleWorkdir');
  const short = (id: string | null | undefined) => (id ? id.slice(0, 8) : t('diff.submoduleNone'));

  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-xs text-gray-600 dark:text-gray-300">
      <FolderGit2 className="w-6 h-6 text-violet-500" />
      <div className="font-semibold text-gray-800 dark:text-gray-100">{t('diff.submoduleTitle')}</div>
      <div className="font-mono text-gray-500">{path}</div>
      {error ? (
        <p className="text-rose-600 dark:text-rose-400">{t('diff.submoduleLoadFailed', { error })}</p>
      ) : (
        <div className="flex items-center gap-3 font-mono">
          <div className="text-center">
            <div className="text-[10px] text-gray-400 font-sans">{fromLabel}</div>
            <div>{short(from)}</div>
          </div>
          <ArrowRight className="w-4 h-4 text-gray-400" />
          <div className="text-center">
            <div className="text-[10px] text-gray-400 font-sans">{toLabel}</div>
            <div>{short(to)}</div>
          </div>
        </div>
      )}
      {module?.status === 'dirty' && <p className="text-amber-700 dark:text-amber-300">{t('diff.submoduleDirty')}</p>}
      {module && module.status !== 'uninitialized' && (
        <button
          type="button"
          onClick={() => {
            if (!openSubmoduleTab(repoPath, module.path, module.name)) {
              toast.error(t('sidebar.submoduleActions.openFailed'));
            }
          }}
          className="px-3 py-1 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-teal-400 text-teal-700 dark:text-teal-300"
        >
          {t('diff.submoduleOpen')}
        </button>
      )}
    </div>
  );
}
