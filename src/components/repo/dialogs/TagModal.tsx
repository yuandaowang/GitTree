import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../../stores/useRepoStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { Tag, X, Plus, Trash2, Upload, Globe } from 'lucide-react';

export function TagModal() {
  const { t } = useTranslation('repo');
  const {
    activeModal,
    setActiveModal,
    tags,
    createTag,
    pushTag,
    deleteTag,
    deleteRemoteTag,
    executingCmd,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      tags: s.tags,
      createTag: s.createTag,
      pushTag: s.pushTag,
      deleteTag: s.deleteTag,
      deleteRemoteTag: s.deleteRemoteTag,
      executingCmd: s.executingCmd,
    }))
  );

  const [tagName, setTagName] = useState('');
  const [tagMessage, setTagMessage] = useState('');
  const [targetCommit, setTargetCommit] = useState('');

  useEscapeKey(activeModal === 'tag', () => setActiveModal(null));

  if (activeModal !== 'tag') return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagName.trim()) return;
    const ok = await createTag(
      tagName.trim(),
      tagMessage.trim() || undefined,
      targetCommit.trim() || undefined
    );
    if (ok) {
      setTagName('');
      setTagMessage('');
      setTargetCommit('');
    }
  };

  const handleDelete = async (name: string) => {
    const ok = await confirmDialog({
      title: t('dialogs.tag.deleteLocalTooltip'),
      message: t('dialogs.tag.confirmDeleteLocal', { name }),
      danger: true,
    });
    if (ok) {
      await deleteTag(name);
    }
  };

  const handleDeleteRemote = async (name: string) => {
    const ok = await confirmDialog({
      title: t('dialogs.tag.deleteRemoteTooltip'),
      message: t('dialogs.tag.confirmDeleteRemote', { name }),
      danger: true,
    });
    if (ok) {
      await deleteRemoteTag(name);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Tag className="w-4 h-4 text-amber-500" />
            <span>{t('dialogs.tag.title')}</span>
          </h2>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Create Tag */}
          <form
            onSubmit={handleCreate}
            className="space-y-3 p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800"
          >
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              {t('dialogs.tag.createTitle')}
            </span>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder={t('dialogs.tag.namePlaceholder')}
                className="h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-amber-500 font-mono"
              />
              <input
                type="text"
                value={targetCommit}
                onChange={(e) => setTargetCommit(e.target.value)}
                placeholder={t('dialogs.tag.targetPlaceholder')}
                className="h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-amber-500 font-mono"
              />
            </div>
            <input
              type="text"
              value={tagMessage}
              onChange={(e) => setTagMessage(e.target.value)}
              placeholder={t('dialogs.tag.messagePlaceholder')}
              className="w-full h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-amber-500"
            />
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={executingCmd || !tagName.trim()}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('dialogs.tag.createButton')}</span>
              </button>
            </div>
          </form>

          {/* Tag List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-700 dark:text-gray-300">
                {t('dialogs.tag.listTitle', { count: tags.length })}
              </span>
              {tags.length > 0 && (
                <button
                  type="button"
                  onClick={() => void pushTag()}
                  disabled={executingCmd}
                  className="text-teal-600 hover:text-teal-700 dark:text-teal-400 font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <Upload className="w-3 h-3" />
                  <span>{t('dialogs.tag.pushAll')}</span>
                </button>
              )}
            </div>
            <div className="max-h-52 overflow-y-auto space-y-1 pr-1">
              {tags.length === 0 ? (
                <div className="py-4 text-center text-gray-400">{t('dialogs.tag.empty')}</div>
              ) : (
                tags.map((tItem) => (
                  <div
                    key={tItem.name}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-800 text-xs"
                  >
                    <div className="flex items-center gap-2 truncate min-w-0 pr-2">
                      <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="font-bold font-mono">{tItem.name}</span>
                      {tItem.message && (
                        <span className="text-gray-400 truncate text-[11px]">{tItem.message}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void pushTag(tItem.name)}
                        disabled={executingCmd}
                        className="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 hover:bg-teal-600 hover:text-white font-medium flex items-center gap-1 transition-colors"
                        title={t('dialogs.tag.pushTooltip')}
                      >
                        <Upload className="w-3 h-3" />
                        <span>{t('dialogs.tag.push')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRemote(tItem.name)}
                        disabled={executingCmd}
                        className="p-1 hover:text-rose-600 text-gray-400"
                        title={t('dialogs.tag.deleteRemoteTooltip')}
                      >
                        <Globe className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(tItem.name)}
                        className="p-1 hover:text-rose-600 text-gray-400"
                        title={t('dialogs.tag.deleteLocalTooltip')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
