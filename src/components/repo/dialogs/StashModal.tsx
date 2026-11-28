import { useState } from 'react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { tauriApi } from '../../../lib/tauri';
import { Archive, X, Plus, Trash2, ArrowUpRight } from 'lucide-react';

export function StashModal() {
  const {
    activeModal,
    setActiveModal,
    stashes,
    popStash,
    dropStash,
    executingCmd,
    currentRepoPath,
    loadRepoData,
  } = useRepoStore();

  const [stashMsg, setStashMsg] = useState('');
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  if (activeModal !== 'stash') return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentRepoPath) return;
    setIsSaving(true);
    try {
      const res = await tauriApi.gitStash(
        currentRepoPath,
        stashMsg.trim() || undefined,
        includeUntracked
      );
      if (res.success) {
        setStashMsg('');
        await loadRepoData();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handlePop = async (index: number) => {
    await popStash(index);
  };

  const handleDrop = async (index: number) => {
    if (window.confirm(`Drop stash@{${index}}?`)) {
      await dropStash(index);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Archive className="w-4 h-4 text-blue-500" />
            <span>Manage Stashes</span>
          </h2>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Stash Current Changes */}
          <form onSubmit={handleSave} className="space-y-3 p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              Stash Working Tree Changes
            </span>
            <input
              type="text"
              value={stashMsg}
              onChange={(e) => setStashMsg(e.target.value)}
              placeholder="Stash message (optional)..."
              className="w-full h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-blue-500"
            />
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeUntracked}
                  onChange={(e) => setIncludeUntracked(e.target.checked)}
                  className="rounded border-gray-300 text-teal-600"
                />
                <span className="text-gray-600 dark:text-gray-400">Include untracked files</span>
              </label>

              <button
                type="submit"
                disabled={isSaving || executingCmd}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Stash Changes</span>
              </button>
            </div>
          </form>

          {/* Stash List */}
          <div className="space-y-2">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              Saved Stashes ({stashes.length})
            </span>
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {stashes.length === 0 ? (
                <div className="py-4 text-center text-gray-400">No saved stashes</div>
              ) : (
                stashes.map((s) => (
                  <div
                    key={s.index}
                    className="flex items-center justify-between p-2.5 rounded-lg border bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-800 text-xs"
                  >
                    <div className="flex items-start gap-2 truncate flex-1 min-w-0">
                      <Archive className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                      <div className="truncate">
                        <span className="font-bold font-mono block">stash@{`{${s.index}}`}</span>
                        <span className="text-gray-500 truncate block text-[11px]">{s.message}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handlePop(s.index)}
                        className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 hover:bg-teal-600 hover:text-white font-medium flex items-center gap-1 transition-colors"
                        title="Apply and drop from stash list"
                      >
                        <ArrowUpRight className="w-3 h-3" />
                        <span>Pop</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDrop(s.index)}
                        className="p-1 hover:text-rose-600 text-gray-400"
                        title="Drop stash"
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
