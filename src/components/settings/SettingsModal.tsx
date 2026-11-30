import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { tauriApi } from '../../lib/tauri';
import toast from 'react-hot-toast';
import { Settings, X, FolderPlus, Trash2, Save, FolderSearch } from 'lucide-react';
import type { AppSettings, LanguagePreference } from '../../types';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const { t } = useTranslation(['settings', 'common']);
  const { settings, saveSettings, loadProjects, refreshAllProjects } = useWorkspaceStore(
    useShallow((s) => ({
      settings: s.settings,
      saveSettings: s.saveSettings,
      loadProjects: s.loadProjects,
      refreshAllProjects: s.refreshAllProjects,
    }))
  );
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [newDir, setNewDir] = useState('');
  const [isScanningAll, setIsScanningAll] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft({ ...settings, language: settings.language ?? 'system' });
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
      toast.success(t('settings:toast.scannedSynced', { count: total }));
    } catch (e: unknown) {
      toast.error(t('settings:toast.scanFailed', { error: String(e) }));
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
            <span>{t('settings:title')}</span>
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
          {/* Language & Theme */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                {t('settings:language')}
              </label>
              <select
                value={draft.language ?? 'system'}
                onChange={(e) =>
                  setDraft({ ...draft, language: e.target.value as LanguagePreference })
                }
                className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
              >
                <option value="system">{t('common:language.system')}</option>
                <option value="zh-CN">{t('common:language.zh-CN')}</option>
                <option value="en-US">{t('common:language.en-US')}</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                {t('settings:appearanceTheme')}
              </label>
              <select
                value={draft.theme}
                onChange={(e) =>
                  setDraft({ ...draft, theme: e.target.value as 'light' | 'dark' | 'system' })
                }
                className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
              >
                <option value="system">{t('common:theme.system')}</option>
                <option value="light">{t('common:theme.light')}</option>
                <option value="dark">{t('common:theme.dark')}</option>
              </select>
            </div>
          </div>

          {/* Default Terminal & Refresh Interval */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                {t('settings:defaultTerminal')}
              </label>
              <select
                value={draft.defaultTerminal}
                onChange={(e) => setDraft({ ...draft, defaultTerminal: e.target.value })}
                className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
              >
                <option value="default">{t('settings:terminalOptions.default')}</option>
                <option value="iterm">{t('settings:terminalOptions.iterm')}</option>
                <option value="warp">{t('settings:terminalOptions.warp')}</option>
                <option value="ghostty">{t('settings:terminalOptions.ghostty')}</option>
                <option value="vscode">{t('settings:terminalOptions.vscode')}</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
                {t('settings:refreshInterval')}
              </label>
              <select
                value={draft.refreshInterval}
                onChange={(e) => setDraft({ ...draft, refreshInterval: Number(e.target.value) })}
                className="w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200"
              >
                <option value={0}>{t('settings:refreshOptions.disabled')}</option>
                <option value={30}>{t('settings:refreshOptions.30s')}</option>
                <option value={60}>{t('settings:refreshOptions.60s')}</option>
                <option value={300}>{t('settings:refreshOptions.300s')}</option>
              </select>
            </div>
          </div>

          {/* Scan Directories */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-gray-700 dark:text-gray-300">
                {t('settings:scanDirectories', { count: draft.scanDirectories.length })}
              </label>
              {draft.scanDirectories.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleScanAllDirs()}
                  disabled={isScanningAll}
                  className="text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium inline-flex items-center gap-1"
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                  <span>{isScanningAll ? t('settings:scanning') : t('settings:scanAllNow')}</span>
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newDir}
                onChange={(e) => setNewDir(e.target.value)}
                placeholder={t('settings:dirPlaceholder')}
                className="flex-1 h-8 px-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg font-mono outline-none focus:border-teal-500"
              />
              <button
                type="button"
                onClick={() => void handleAddDirectory()}
                className="px-3 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg font-medium flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{newDir.trim() ? t('common:actions.add') : t('common:actions.browse')}</span>
              </button>
            </div>

            <div className="max-h-32 overflow-y-auto space-y-1">
              {draft.scanDirectories.length === 0 ? (
                <p className="text-[11px] text-gray-400 py-2">{t('settings:noSavedDirs')}</p>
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
              {t('common:actions.cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-semibold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('settings:saveSettings')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
