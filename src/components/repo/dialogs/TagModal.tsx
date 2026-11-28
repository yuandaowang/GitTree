import { useState } from 'react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { Tag, X, Plus, Trash2 } from 'lucide-react';

export function TagModal() {
  const { activeModal, setActiveModal, tags, createTag, deleteTag, executingCmd } = useRepoStore();
  const [tagName, setTagName] = useState('');
  const [tagMessage, setTagMessage] = useState('');

  if (activeModal !== 'tag') return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagName.trim()) return;
    const ok = await createTag(tagName.trim(), tagMessage.trim() || undefined);
    if (ok) {
      setTagName('');
      setTagMessage('');
      setActiveModal(null);
    }
  };

  const handleDelete = async (name: string) => {
    if (window.confirm(`Delete tag "${name}"?`)) {
      await deleteTag(name);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Tag className="w-4 h-4 text-amber-500" />
            <span>Manage Tags</span>
          </h2>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Create Tag */}
          <form onSubmit={handleCreate} className="space-y-3 p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              Create Tag at current HEAD
            </span>
            <input
              type="text"
              value={tagName}
              onChange={(e) => setTagName(e.target.value)}
              placeholder="Tag name (e.g. v1.0.0)"
              className="w-full h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-amber-500 font-mono"
            />
            <input
              type="text"
              value={tagMessage}
              onChange={(e) => setTagMessage(e.target.value)}
              placeholder="Tag annotation message (optional)..."
              className="w-full h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-amber-500"
            />
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={executingCmd || !tagName.trim()}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Tag</span>
              </button>
            </div>
          </form>

          {/* Tag List */}
          <div className="space-y-2">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              Tags ({tags.length})
            </span>
            <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
              {tags.length === 0 ? (
                <div className="py-4 text-center text-gray-400">No tags in repository</div>
              ) : (
                tags.map((t) => (
                  <div
                    key={t.name}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-800 text-xs"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="font-bold font-mono">{t.name}</span>
                      {t.message && <span className="text-gray-400 truncate text-[11px]">{t.message}</span>}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(t.name)}
                      className="p-1 hover:text-rose-600 text-gray-400"
                      title="Delete tag"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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
