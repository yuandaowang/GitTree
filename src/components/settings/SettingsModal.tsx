import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { DEFAULT_APP_SETTINGS, applyAccentColor, normalizeAppSettings } from '../../lib/settings';
import { tauriApi } from '../../lib/tauri';
import { mergeScanIssues } from '../../lib/scanIssues';
import toast from 'react-hot-toast';
import {
  Settings,
  X,
  Save,
  RotateCcw,
  Sliders,
  GitBranch,
  Wrench,
  Layers,
} from 'lucide-react';
import type { AppSettings, ScanIssue } from '../../types';
import {
  GeneralTab,
  GitSyncTab,
  ToolsDirsTab,
  WorkspaceDataTab,
} from './SettingsTabs';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SettingsTabId = 'general' | 'git' | 'tools' | 'workspace';

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const { t } = useTranslation(['settings', 'common']);
  const { settings, saveSettings, scanConfiguredDirectories, loadSettings, loadProjects, refreshAllProjects } =
    useWorkspaceStore(
      useShallow((s) => ({
        settings: s.settings,
        saveSettings: s.saveSettings,
        scanConfiguredDirectories: s.scanConfiguredDirectories,
        loadSettings: s.loadSettings,
        loadProjects: s.loadProjects,
        refreshAllProjects: s.refreshAllProjects,
      }))
    );

  const [activeTab, setActiveTab] = useState<SettingsTabId>('general');
  const [draft, setDraft] = useState<AppSettings>(() => normalizeAppSettings(settings));
  const [newDir, setNewDir] = useState('');
  const [isScanningAll, setIsScanningAll] = useState(false);
  const [scanIssues, setScanIssues] = useState<ScanIssue[]>([]);

  useEffect(() => {
    if (isOpen) {
      setDraft(normalizeAppSettings(settings));
      setNewDir('');
      setScanIssues([]);
    }
  }, [isOpen, settings]);

  // Live preview draft accent color while the modal is open, restoring saved color on cancel/close.
  useEffect(() => {
    if (!isOpen) return;
    applyAccentColor(draft.accentColor, false);
    return () => {
      applyAccentColor(settings.accentColor, false);
    };
  }, [isOpen, draft.accentColor, settings.accentColor]);

  const isDirty = useMemo(() => {
    const normalizedSettings = normalizeAppSettings(settings);
    const normalizedDraft = normalizeAppSettings(draft);
    return JSON.stringify(normalizedSettings) !== JSON.stringify(normalizedDraft);
  }, [settings, draft]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen) return null;

  const updateDraft = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    if (key === 'scanDirectories' || key === 'scanDepth') setScanIssues([]);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleAddDirectory = async () => {
    const picked = newDir.trim() || (await tauriApi.pickDirectory());
    if (!picked) return;
    if (!draft.scanDirectories.includes(picked)) {
      updateDraft('scanDirectories', [...draft.scanDirectories, picked]);
    }
    setNewDir('');
  };

  const handleScanAllDirs = async (retry?: ScanIssue) => {
    if (draft.scanDirectories.length === 0) return;
    setIsScanningAll(true);
    try {
      const { added, issues } = await scanConfiguredDirectories(
        retry ? [retry.path] : draft.scanDirectories, retry?.retryDepth ?? draft.scanDepth
      );
      setScanIssues(mergeScanIssues(issues, scanIssues, retry));
      if (added > 0) {
        toast.success(t('settings:toast.scannedSynced', { count: added }));
      } else if (!issues.length) {
        toast(t('settings:toast.scanNoneNew'));
      }
    } catch (e: unknown) {
      toast.error(t('settings:toast.scanFailed', { error: String(e) }));
    } finally {
      setIsScanningAll(false);
    }
  };

  const handleResetDefaults = async () => {
    const ok = await confirmDialog({
      title: t('settings:resetConfirmTitle'),
      message: t('settings:resetConfirmMessage'),
      confirmText: t('settings:resetDefaults'),
      danger: true,
    });
    if (ok) {
      setDraft({ ...DEFAULT_APP_SETTINGS });
      setScanIssues([]);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings(draft);
    onClose();
  };

  const navItems: { id: SettingsTabId; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: t('settings:tabs.general'), icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'git', label: t('settings:tabs.git'), icon: <GitBranch className="w-3.5 h-3.5" /> },
    { id: 'tools', label: t('settings:tabs.tools'), icon: <Wrench className="w-3.5 h-3.5" /> },
    { id: 'workspace', label: t('settings:tabs.workspace'), icon: <Layers className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-3xl h-[560px] max-h-[88vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <Settings className="w-4 h-4 text-teal-600" />
              <span>{t('settings:title')}</span>
            </h2>
            {isDirty && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-medium">
                {t('settings:unsavedChanges')}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Sidebar + Active Tab Form */}
        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col text-xs">
          <div className="flex-1 min-h-0 flex">
            {/* Left Sidebar */}
            <nav
              aria-label={t('settings:title')}
              className="w-44 shrink-0 border-r border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/50 p-2.5 space-y-1"
            >
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left font-medium transition-colors ${active
                      ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/80'
                      : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800/70 hover:text-gray-900 dark:hover:text-gray-100 border border-transparent'
                      }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5">
              {activeTab === 'general' && (
                <GeneralTab draft={draft} updateDraft={updateDraft} />
              )}
              {activeTab === 'git' && (
                <GitSyncTab draft={draft} updateDraft={updateDraft} />
              )}
              {activeTab === 'tools' && (
                <ToolsDirsTab
                  draft={draft}
                  updateDraft={updateDraft}
                  newDir={newDir}
                  setNewDir={setNewDir}
                  isScanningAll={isScanningAll}
                  scanIssues={scanIssues}
                  onAddDirectory={handleAddDirectory}
                  onScanAllDirs={handleScanAllDirs}
                />
              )}
              {activeTab === 'workspace' && (
                <WorkspaceDataTab
                  draft={draft}
                  updateDraft={updateDraft}
                  onWorkspaceImported={async () => {
                    await loadSettings();
                    await loadProjects();
                    void refreshAllProjects(true);
                  }}
                />
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/30 shrink-0">
            <button
              type="button"
              onClick={() => void handleResetDefaults()}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-medium inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('settings:resetDefaults')}</span>
            </button>

            <div className="flex items-center gap-2">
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
          </div>
        </form>
      </div>
    </div>
  );
}
