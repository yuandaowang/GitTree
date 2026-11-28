import { useState, useEffect } from 'react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { tauriApi } from '../../lib/tauri';
import toast from 'react-hot-toast';
import { Settings, X, FolderPlus, Trash2, Save, FolderSearch } from 'lucide-react';
import type { AppSettings } from '../../types';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const { settings, saveSettings, loadProjects, refreshAllProjects } = useWorkspaceStore();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [newDir, setNewDir] = useState('');
  const [isScanningAll, setIsScanningAll] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleAddDirectory = async () => {
    const picked = newDir.trim() || (await tauriApi.pickDirectory());
    if (!picked) return;
    if (!draft.scanDirectories.includes(picked)) {
      setDraft({ ...draft, scanDirectories: [...draft.scanDirectories, picked] });
    }
    setNewDir('');
  };

  const handleScanAllDirs = async () => {
    if (draft.scanDirectories.length === 0) return;
    setIsScanningAll(true);
    try {
      let total = 0;
      for (const dir of draft.scanDirectories) {
        const found = await tauriApi.scanDirectory(dir, 3);
        for (const p of found) {
          await tauriApi.upsertProject(p);
        }
        total += found.length;
      }
      await loadProjects();
      void refreshAllProjects(true);
      toast.success(`Scanned and synced ${total} repositories`);
    } catch (e: unknown) {
      toast.error(`Scan failed: ${String(e)}`);
    } finally {
      setIsScanningAll(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Settings className="w-4 h-4 text-teal-600" />
            <span>GitTree Settings</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5 text-xs">
          {/* Theme */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                Appearance Theme
              </label>
              <select
                value={draft.theme}
                onChange={(e) =>
                  setDraft({ ...draft, theme: e.target.value as 'light' | 'dark' | 'system' })
                }
                className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
              >
                <option value="system">System Default</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                Default Terminal / Editor
              </label>
              <select
                value={draft.defaultTerminal}
                onChange={(e) => setDraft({ ...draft, defaultTerminal: e.target.value })}
                className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
              >
                <option value="default">macOS Terminal</option>
                <option value="iterm">iTerm2</option>
                <option value="warp">Warp</option>
                <option value="ghostty">Ghostty</option>
                <option value="vscode">Visual Studio Code</option>
              </select>
            </div>
          </div>

          {/* Refresh Interval */}
          <div>
            <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
              Background Status Refresh Interval
            </label>
            <select
              value={draft.refreshInterval}
              onChange={(e) => setDraft({ ...draft, refreshInterval: Number(e.target.value) })}
              className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
            >
              <option value={0}>Disabled (FSEvents local watch only)</option>
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every 60 seconds (Recommended)</option>
              <option value={300}>Every 5 minutes</option>
            </select>
          </div>

          {/* Scan Directories */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-gray-700 dark:text-gray-300">
                Workspace Scan Directories ({draft.scanDirectories.length})
              </label>
              {draft.scanDirectories.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleScanAllDirs()}
                  disabled={isScanningAll}
                  className="text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium inline-flex items-center gap-1"
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                  <span>{isScanningAll ? 'Scanning...' : 'Scan All Now'}</span>
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newDir}
                onChange={(e) => setNewDir(e.target.value)}
                placeholder="/Users/username/Coding (or click Browse)"
                className="flex-1 h-8 px-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg font-mono outline-none focus:border-teal-500"
              />
              <button
                type="button"
                onClick={() => void handleAddDirectory()}
                className="px-3 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg font-medium flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{newDir.trim() ? 'Add' : 'Browse'}</span>
              </button>
            </div>

            <div className="max-h-32 overflow-y-auto space-y-1">
              {draft.scanDirectories.length === 0 ? (
                <p className="text-[11px] text-gray-400 py-2">No saved scan directories.</p>
              ) : (
                draft.scanDirectories.map((dir) => (
                  <div
                    key={dir}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 font-mono text-[11px]"
                  >
                    <span className="truncate">{dir}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          scanDirectories: draft.scanDirectories.filter((d) => d !== dir),
                        })
                      }
                      className="text-gray-400 hover:text-rose-600 p-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
