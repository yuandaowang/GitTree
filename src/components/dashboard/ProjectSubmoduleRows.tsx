import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ChevronDown, ChevronRight, FolderGit2 } from 'lucide-react';
import type { SubmoduleInfo } from '../../types';
import { tauriApi } from '../../lib/tauri';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

const STATUS_DOT: Record<SubmoduleInfo['status'], string> = {
  clean: 'bg-emerald-500',
  uninitialized: 'bg-gray-300 dark:bg-gray-600',
  pointer_mismatch: 'bg-amber-500',
  dirty: 'bg-rose-500',
};

/** Collapsed by default; the list is only read from disk once the user expands it. */
export function ProjectSubmoduleRows({ repoPath }: { repoPath: string }) {
  const { t } = useTranslation(['dashboard', 'repo']);
  const openSubmoduleTab = useWorkspaceStore((s) => s.openSubmoduleTab);
  const [expanded, setExpanded] = useState(false);
  const [modules, setModules] = useState<SubmoduleInfo[] | null>(null);

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    void tauriApi
      .getSubmodules(repoPath)
      .then((list) => {
        if (!cancelled) setModules(list);
      })
      .catch(() => {
        if (!cancelled) setModules([]);
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, repoPath]);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="text-[11px] text-gray-500 dark:text-gray-400"
    >
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="flex items-center gap-1 hover:text-teal-700 dark:hover:text-teal-300"
      >
        {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        <FolderGit2 className="w-3 h-3 text-violet-500" />
        <span>
          {t('dashboard:card.submodules')}
          {modules ? ` (${modules.length})` : ''}
        </span>
      </button>
      {expanded && (
        <ul className="mt-1 ml-4 space-y-0.5">
          {modules === null ? (
            <li className="text-gray-400">…</li>
          ) : modules.length === 0 ? (
            <li className="text-gray-400">{t('repo:sidebar.noSubmodules')}</li>
          ) : (
            modules.map((module) => (
              <li key={module.path}>
                <button
                  type="button"
                  disabled={module.status === 'uninitialized'}
                  onClick={() => {
                    if (!openSubmoduleTab(repoPath, module.path, module.name)) {
                      toast.error(t('repo:sidebar.submoduleActions.openFailed'));
                    }
                  }}
                  title={t(`repo:sidebar.submoduleStatus.${module.status}`)}
                  className="w-full flex items-center gap-1.5 text-left rounded px-1 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[module.status]}`} />
                  <span className="font-mono truncate">{module.path}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
