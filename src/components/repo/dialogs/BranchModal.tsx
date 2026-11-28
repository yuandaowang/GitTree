import { useState } from 'react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { GitBranch, X, Plus, Trash2 } from 'lucide-react';

export function BranchModal() {
  const {
    activeModal,
    setActiveModal,
    branches,
    createBranch,
    checkoutBranch,
    deleteBranch,
    executingCmd,
  } = useRepoStore();

  const [newBranchName, setNewBranchName] = useState('');
  const [checkoutNew, setCheckoutNew] = useState(true);

  if (activeModal !== 'branch') return null;

  const localBranches = branches.filter((b) => !b.isRemote);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    const ok = await createBranch(newBranchName.trim(), checkoutNew);
    if (ok) {
      setNewBranchName('');
      setActiveModal(null);
    }
  };

  const handleDelete = async (name: string) => {
    if (window.confirm(`Delete branch "${name}"?`)) {
      await deleteBranch(name, false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-teal-600" />
            <span>Manage Branches</span>
          </h2>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Create Form */}
          <form onSubmit={handleCreate} className="space-y-3 p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              Create New Branch
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="e.g. feature/auth-flow"
                className="flex-1 h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
              />
              <button
                type="submit"
                disabled={executingCmd || !newBranchName.trim()}
                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create</span>
              </button>
            </div>
            <label className="flex items-center gap-2 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={checkoutNew}
                onChange={(e) => setCheckoutNew(e.target.checked)}
                className="rounded border-gray-300 text-teal-600"
              />
              <span className="text-gray-600 dark:text-gray-400">Checkout after create</span>
            </label>
          </form>

          {/* Existing Local Branches */}
          <div className="space-y-2">
            <span className="font-bold text-gray-700 dark:text-gray-300 block">
              Local Branches ({localBranches.length})
            </span>
            <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
              {localBranches.map((b) => (
                <div
                  key={b.name}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${
                    b.isCurrent
                      ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-900 dark:text-teal-200 font-bold'
                      : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-800 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <GitBranch className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    <span className="truncate font-mono">{b.name}</span>
                    {b.isCurrent && (
                      <span className="text-[10px] bg-teal-600 text-white px-1.5 py-0.2 rounded font-sans">
                        CURRENT
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!b.isCurrent && (
                      <button
                        type="button"
                        onClick={() => void checkoutBranch(b.name)}
                        className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 hover:bg-teal-600 hover:text-white font-medium transition-colors"
                      >
                        Checkout
                      </button>
                    )}
                    {!b.isCurrent && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(b.name)}
                        className="p-1 hover:text-rose-600 text-gray-400"
                        title="Delete branch"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
