import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { GitFork, X } from 'lucide-react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { tauriApi } from '../../../lib/tauri';
import toast from 'react-hot-toast';

export function RemoteModal() {
  const { t } = useTranslation(['repo', 'common']);
  const { activeModal, setActiveModal, currentRepoPath, remotes, loadRepoData } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      currentRepoPath: s.currentRepoPath,
      remotes: s.remotes,
      loadRepoData: s.loadRepoData,
    }))
  );
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  useEscapeKey(activeModal === 'remote', () => setActiveModal(null));
  if (activeModal !== 'remote' || !currentRepoPath) return null;

  const refresh = async () => {
    await loadRepoData({ silent: true });
    void useWorkspaceStore.getState().refreshSingleProjectByPath(currentRepoPath);
  };

  const run = async (action: () => Promise<{ success: boolean; stderr: string }>) => {
    setBusy(true);
    try {
      const result = await action();
      if (!result.success) {
        toast.error(result.stderr || t('dialogs.remote.failed'));
        return;
      }
      setName('');
      setUrl('');
      await refresh();
    } catch (error: unknown) {
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <GitFork className="w-4 h-4 text-teal-600" />
            {t('dialogs.remote.title')}
          </h2>
          <button type="button" onClick={() => setActiveModal(null)} aria-label={t('common:actions.close')} className="text-gray-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3 text-xs">
          {remotes.length === 0 && <p className="text-gray-500">{t('dialogs.remote.empty')}</p>}
          {remotes.map((remote) => (
            <form
              key={remote.name}
              className="grid grid-cols-[7rem_1fr_auto] gap-2 items-center"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const nextName = String(data.get('name') || '');
                const nextUrl = String(data.get('url') || '');
                void run(async () => {
                  if (nextName !== remote.name) {
                    const renamed = await tauriApi.gitRemoteRename(currentRepoPath, remote.name, nextName);
                    if (!renamed.success) return renamed;
                  }
                  if (nextUrl !== remote.url) {
                    return tauriApi.gitRemoteSetUrl(currentRepoPath, nextName, nextUrl);
                  }
                  return { success: true, stderr: '' };
                });
              }}
            >
              <input name="name" aria-label={t('dialogs.remote.name')} defaultValue={remote.name} className="h-8 px-2 font-mono rounded border border-gray-200 dark:border-gray-700 bg-transparent" />
              <input name="url" aria-label={t('dialogs.remote.url')} defaultValue={remote.url} className="h-8 px-2 font-mono rounded border border-gray-200 dark:border-gray-700 bg-transparent" />
              <div className="flex gap-1">
                <button type="submit" disabled={busy} className="px-2 py-1 rounded bg-teal-600 text-white">{t('dialogs.remote.save')}</button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void confirmDialog({
                      title: t('dialogs.remote.removeTitle'),
                      message: t('dialogs.remote.removeConfirm', { name: remote.name }),
                      danger: true,
                    }).then((ok) => {
                      if (ok) void run(() => tauriApi.gitRemoteRemove(currentRepoPath, remote.name));
                    });
                  }}
                  className="px-2 py-1 rounded border border-rose-200 text-rose-600"
                >
                  {t('dialogs.remote.remove')}
                </button>
              </div>
            </form>
          ))}
          <form
            className="grid grid-cols-[7rem_1fr_auto] gap-2 items-center pt-2 border-t border-gray-100 dark:border-gray-800"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => tauriApi.gitRemoteAdd(currentRepoPath, name, url));
            }}
          >
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('dialogs.remote.name')} className="h-8 px-2 font-mono rounded border border-gray-200 dark:border-gray-700 bg-transparent" />
            <input value={url} onChange={(event) => setUrl(event.target.value)} aria-label={t('dialogs.remote.url')} placeholder="https://..." className="h-8 px-2 font-mono rounded border border-gray-200 dark:border-gray-700 bg-transparent" />
            <button type="submit" disabled={busy || !name.trim() || !url.trim()} className="px-2 py-1 rounded bg-teal-600 text-white disabled:opacity-40">
              {t('dialogs.remote.add')}
            </button>
          </form>
          {!remotes.some((remote) => remote.name === 'upstream') && (
            <button type="button" onClick={() => setName('upstream')} className="text-teal-700 dark:text-teal-300">
              {t('dialogs.remote.addUpstream')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
