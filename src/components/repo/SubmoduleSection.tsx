import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ChevronDown, ChevronRight, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { GitExecResult, SubmoduleInfo } from '../../types';
import { tauriApi } from '../../lib/tauri';
import { confirmDialog } from '../../stores/useConfirmStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

const STATUS_TONE: Record<SubmoduleInfo['status'], string> = {
  clean: 'text-gray-400',
  uninitialized: 'text-gray-400 italic',
  pointer_mismatch: 'text-amber-600 dark:text-amber-400',
  dirty: 'text-rose-600 dark:text-rose-400',
};

const INPUT_CLASS =
  'w-full h-7 px-2 font-mono text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-teal-500';

/** Lazily loaded submodule list with the update, sync, add, and remove actions. */
export function SubmoduleSection() {
  const { t } = useTranslation('repo');
  const currentRepoPath = useRepoStore((s) => s.currentRepoPath);
  const loadRepoData = useRepoStore((s) => s.loadRepoData);
  const openSubmoduleTab = useWorkspaceStore((s) => s.openSubmoduleTab);
  const [expanded, setExpanded] = useState(false);
  const [modules, setModules] = useState<SubmoduleInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState('');
  const [path, setPath] = useState('');

  const reload = useCallback(async () => {
    if (!currentRepoPath) return;
    try {
      setModules(await tauriApi.getSubmodules(currentRepoPath));
    } catch {
      setModules([]);
    }
  }, [currentRepoPath]);

  useEffect(() => {
    if (expanded) void reload();
  }, [expanded, reload]);

  const run = async (action: () => Promise<GitExecResult | void>) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await action();
      if (result && !result.success) {
        toast.error(t('sidebar.submoduleActions.failed', { error: result.stderr || `exit ${result.code}` }));
        return;
      }
      toast.success(t('sidebar.submoduleActions.done'));
      await Promise.all([reload(), loadRepoData({ silent: true })]);
    } catch (err: unknown) {
      toast.error(t('sidebar.submoduleActions.failed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  if (!currentRepoPath) return null;
  const repoPath = currentRepoPath;

  const updateRemote = async () => {
    const ok = await confirmDialog({
      title: t('sidebar.submoduleActions.updateRemote'),
      message: t('sidebar.submoduleActions.updateRemoteConfirm'),
    });
    if (ok) await run(() => tauriApi.gitSubmoduleUpdate(repoPath, true, true));
  };

  const remove = async (module: SubmoduleInfo) => {
    const ok = await confirmDialog({
      title: t('sidebar.submoduleActions.removeTitle'),
      message: t('sidebar.submoduleActions.removeConfirm', { path: module.path }),
      danger: true,
    });
    if (ok) await run(() => tauriApi.gitSubmoduleRemove(repoPath, module.path));
  };

  const submitAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextUrl = url.trim();
    const nextPath = path.trim();
    if (!nextUrl || !nextPath) return;
    await run(async () => {
      const result = await tauriApi.gitSubmoduleAdd(repoPath, nextUrl, nextPath);
      if (result.success) {
        setAdding(false);
        setUrl('');
        setPath('');
      }
      return result;
    });
  };

  return (
    <div className="px-3 py-1 space-y-0.5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex-1 flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>{t('sidebar.submodules', { count: modules.length })}</span>
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>
        {expanded && (
          <button
            type="button"
            onClick={() => setAdding(!adding)}
            aria-label={t('sidebar.submoduleActions.add')}
            title={t('sidebar.submoduleActions.add')}
            className="p-1 rounded text-teal-600 dark:text-teal-400 hover:bg-gray-200/50 dark:hover:bg-gray-800/50"
          >
            <Plus className="w-3 h-3" />
          </button>
        )}
      </div>

      {expanded && (
        <div className="space-y-0.5 pl-1">
          {adding && (
            <form onSubmit={(event) => void submitAdd(event)} className="space-y-1 px-2 py-1.5">
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder={t('sidebar.submoduleActions.url')}
                aria-label={t('sidebar.submoduleActions.url')}
                className={INPUT_CLASS}
              />
              <input
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder={t('sidebar.submoduleActions.path')}
                aria-label={t('sidebar.submoduleActions.path')}
                className={INPUT_CLASS}
              />
              <div className="flex justify-end gap-1 text-[10px]">
                <button type="button" onClick={() => setAdding(false)} className="px-2 py-0.5 rounded border border-gray-200 dark:border-gray-700">
                  {t('sidebar.submoduleActions.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy || !url.trim() || !path.trim()}
                  className="px-2 py-0.5 rounded bg-teal-600 text-white disabled:opacity-40"
                >
                  {t('sidebar.submoduleActions.submit')}
                </button>
              </div>
            </form>
          )}

          {modules.length === 0 ? (
            <span className="px-2 py-1 text-[10px] text-gray-400 block">{t('sidebar.noSubmodules')}</span>
          ) : (
            modules.map((module) => (
              <div key={module.path} className="group flex items-start gap-1 px-2 py-1 rounded-md text-[11px] hover:bg-gray-200/50 dark:hover:bg-gray-800/50">
                <div className="min-w-0 flex-1">
                  <div className="font-mono truncate text-gray-700 dark:text-gray-200" title={module.url}>
                    {module.path}
                  </div>
                  <div className={`text-[10px] ${STATUS_TONE[module.status]}`}>
                    {t(`sidebar.submoduleStatus.${module.status}`)}
                  </div>
                </div>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    disabled={module.status === 'uninitialized'}
                    onClick={() => {
                      if (!openSubmoduleTab(repoPath, module.path, module.name)) {
                        toast.error(t('sidebar.submoduleActions.openFailed'));
                      }
                    }}
                    aria-label={t('sidebar.submoduleActions.open')}
                    title={t('sidebar.submoduleActions.open')}
                    className="p-0.5 rounded text-gray-500 hover:text-teal-600 disabled:opacity-30"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => tauriApi.gitSubmoduleUpdate(repoPath, true, false, module.path))}
                    aria-label={t('sidebar.submoduleActions.updateOne')}
                    title={t('sidebar.submoduleActions.updateOne')}
                    className="p-0.5 rounded text-gray-500 hover:text-teal-600 disabled:opacity-30"
                  >
                    <RefreshCw className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(module)}
                    aria-label={t('sidebar.submoduleActions.remove')}
                    title={t('sidebar.submoduleActions.remove')}
                    className="p-0.5 rounded text-gray-500 hover:text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )}

          <div className="flex flex-wrap gap-x-2 px-2 py-1 text-[10px] text-teal-700 dark:text-teal-300">
            <button type="button" disabled={busy} onClick={() => void run(() => tauriApi.gitSubmoduleUpdate(repoPath, true, false))} className="hover:underline disabled:opacity-40">
              {t('sidebar.submoduleActions.updateAll')}
            </button>
            <button type="button" disabled={busy || modules.length === 0} onClick={() => void updateRemote()} className="hover:underline disabled:opacity-40">
              {t('sidebar.submoduleActions.updateRemote')}
            </button>
            <button type="button" disabled={busy || modules.length === 0} onClick={() => void run(() => tauriApi.gitSubmoduleSync(repoPath))} className="hover:underline disabled:opacity-40">
              {t('sidebar.submoduleActions.sync')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
