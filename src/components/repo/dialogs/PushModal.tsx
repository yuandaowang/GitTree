import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../../stores/useRepoStore';
import { Upload, X } from 'lucide-react';

export function PushModal() {
  const { t } = useTranslation(['repo', 'common']);
  const { activeModal, setActiveModal, doPush, executingCmd, branches } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      doPush: s.doPush,
      executingCmd: s.executingCmd,
      branches: s.branches,
    }))
  );
  const [remote] = useState('origin');
  const [setUpstream, setSetUpstream] = useState(true);

  if (activeModal !== 'push') return null;

  const currentBranch = branches.find((b) => b.isCurrent)?.name || '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await doPush(remote, currentBranch, setUpstream);
    if (ok) setActiveModal(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Upload className="w-4 h-4 text-teal-600" />
            <span>{t('repo:dialogs.push.title')}</span>
          </h2>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div>
            <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1">
              {t('repo:dialogs.push.remote')}
            </label>
            <input
              type="text"
              readOnly
              value={remote}
              className="w-full h-8 px-3 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-600 dark:text-gray-400"
            />
          </div>

          <div>
            <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1">
              {t('repo:dialogs.push.branch')}
            </label>
            <input
              type="text"
              readOnly
              value={currentBranch}
              className="w-full h-8 px-3 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-600 dark:text-gray-400 font-mono"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={setUpstream}
              onChange={(e) => setSetUpstream(e.target.checked)}
              className="rounded border-gray-300 text-teal-600"
            />
            <span className="text-gray-700 dark:text-gray-300">
              {t('repo:dialogs.push.setUpstream')}
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 hover:bg-gray-100 font-medium"
            >
              {t('common:actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={executingCmd}
              className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <span>{executingCmd ? t('repo:dialogs.push.submitting') : t('repo:dialogs.push.submit')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
