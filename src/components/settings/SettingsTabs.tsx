import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import {
  FolderPlus,
  FolderSearch,
  Trash2,
  FolderOpen,
  UserCheck,
  Download,
  Upload,
  Activity,
  Check,
  ArrowUpCircle,
  RefreshCw,
} from 'lucide-react';
import type { AppSettings, DiagnosticsInfo, DiffViewMode, LanguagePreference, ScanIssue } from '../../types';
import { ScanIssues } from '../common/ScanIssues';
import { ACCENT_COLOR_PRESETS } from '../../lib/settings';
import { parseProtectedBranches } from '../../lib/protectedBranch';
import { tauriApi } from '../../lib/tauri';
import { getVisibleAvailableUpdate } from '../../lib/updater';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

interface TabProps {
  draft: AppSettings;
  updateDraft: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
}

const INPUT_CLASS =
  'w-full h-8 px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200 outline-none focus:border-teal-500 transition-colors';

function SettingsField({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="font-semibold text-gray-700 dark:text-gray-300 block">{label}</label>
      {children}
      {description && (
        <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">{description}</p>
      )}
    </div>
  );
}

function SettingsToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4 p-3 rounded-xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800 cursor-pointer hover:border-teal-300 dark:hover:border-teal-800 transition-colors">
      <div className="space-y-0.5">
        <div className="font-semibold text-gray-800 dark:text-gray-200">{label}</div>
        {description && (
          <div className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
            {description}
          </div>
        )}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-teal-600 focus:ring-teal-500 cursor-pointer shrink-0"
      />
    </label>
  );
}

/** Keeps the raw text while typing so a trailing comma survives until the next name is entered. */
function BranchListInput({
  value,
  onChange,
  placeholder,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const joined = value.join(', ');
  const [text, setText] = useState(joined);

  useEffect(() => {
    setText((current) => (parseProtectedBranches(current).join(', ') === joined ? current : joined));
  }, [joined]);

  return (
    <input
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseProtectedBranches(e.target.value));
      }}
      onBlur={() => setText(joined)}
      className={INPUT_CLASS}
      placeholder={placeholder}
    />
  );
}

export function GeneralTab({ draft, updateDraft }: TabProps) {
  const { t } = useTranslation(['settings', 'common']);
  const {
    appVersion,
    isCheckingUpdate,
    updateInfo,
    skippedUpdateVersion,
    loadAppVersion,
    checkForUpdates,
    openUpdateModal,
  } = useWorkspaceStore(
    useShallow((s) => ({
      appVersion: s.appVersion,
      isCheckingUpdate: s.isCheckingUpdate,
      updateInfo: s.updateInfo,
      skippedUpdateVersion: s.skippedUpdateVersion,
      loadAppVersion: s.loadAppVersion,
      checkForUpdates: s.checkForUpdates,
      openUpdateModal: s.openUpdateModal,
    }))
  );

  useEffect(() => {
    void loadAppVersion();
  }, [loadAppVersion]);

  const visibleUpdate = getVisibleAvailableUpdate(updateInfo, skippedUpdateVersion);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SettingsField label={t('settings:language')}>
          <select
            value={draft.language ?? 'system'}
            onChange={(e) => updateDraft('language', e.target.value as LanguagePreference)}
            className={INPUT_CLASS}
          >
            <option value="system">{t('common:language.system')}</option>
            <option value="zh-CN">{t('common:language.zh-CN')}</option>
            <option value="en-US">{t('common:language.en-US')}</option>
          </select>
        </SettingsField>

        <SettingsField label={t('settings:appearanceTheme')}>
          <select
            value={draft.theme}
            onChange={(e) =>
              updateDraft('theme', e.target.value as 'light' | 'dark' | 'system')
            }
            className={INPUT_CLASS}
          >
            <option value="system">{t('common:theme.system')}</option>
            <option value="light">{t('common:theme.light')}</option>
            <option value="dark">{t('common:theme.dark')}</option>
          </select>
        </SettingsField>
      </div>

      <SettingsField
        label={t('settings:accentColor')}
        description={t('settings:accentColorDesc')}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
          {ACCENT_COLOR_PRESETS.map((preset) => {
            const active = draft.accentColor === preset.id;
            const label = t(`settings:accentColors.${preset.id}`);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateDraft('accentColor', preset.id)}
                aria-pressed={active}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left transition-all ${
                  active
                    ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40 text-gray-900 dark:text-gray-100 ring-1 ring-teal-500/40 font-semibold'
                    : 'border-gray-200 dark:border-gray-700/80 bg-white dark:bg-gray-800/50 text-gray-700 dark:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0 flex items-center justify-center shadow-xs"
                  style={{ backgroundColor: preset.swatchHex }}
                >
                  {active && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                </span>
                <span className="truncate text-[11px]">{label}</span>
              </button>
            );
          })}
        </div>
      </SettingsField>

      <SettingsToggle
        label={t('settings:confirmBeforeDiscard')}
        description={t('settings:confirmBeforeDiscardDesc')}
        checked={draft.confirmBeforeDiscard}
        onChange={(checked) => updateDraft('confirmBeforeDiscard', checked)}
      />

      <SettingsToggle
        label={t('settings:checkUpdatesOnStartup')}
        description={t('settings:checkUpdatesOnStartupDesc')}
        checked={draft.checkUpdatesOnStartup}
        onChange={(checked) => updateDraft('checkUpdatesOnStartup', checked)}
      />

      <div className="p-3.5 rounded-xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
            <span>{t('settings:update.sectionTitle')}</span>
            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300">
              {appVersion ? `v${appVersion}` : '...'}
            </span>
          </div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">
            {t('settings:update.currentVersion')}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {visibleUpdate ? (
            <button
              type="button"
              onClick={openUpdateModal}
              className="px-2.5 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t('settings:update.availableBadge', { version: visibleUpdate.latestVersion })}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            disabled={isCheckingUpdate}
            onClick={() => void checkForUpdates({ manual: true })}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
            <span>
              {isCheckingUpdate ? t('settings:update.checking') : t('settings:update.checkNow')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function GitSyncTab({ draft, updateDraft }: TabProps) {
  const { t } = useTranslation('settings');
  const [identityName, setIdentityName] = useState('');
  const [identityEmail, setIdentityEmail] = useState('');
  const [loadingIdentity, setLoadingIdentity] = useState(true);
  const [savingIdentity, setSavingIdentity] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingIdentity(true);
    void tauriApi
      .getGlobalGitIdentity()
      .then((res) => {
        if (cancelled) return;
        setIdentityName(res.name);
        setIdentityEmail(res.email);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingIdentity(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveIdentity = async () => {
    setSavingIdentity(true);
    try {
      await tauriApi.setGlobalGitIdentity(identityName, identityEmail);
      toast.success(t('toast.identitySaved'));
    } catch (e: unknown) {
      toast.error(t('toast.identityFailed', { error: String(e) }));
    } finally {
      setSavingIdentity(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-teal-600" />
              <span>{t('globalIdentityTitle')}</span>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
              {t('globalIdentityDesc')}
            </p>
          </div>
          <button
            type="button"
            disabled={loadingIdentity || savingIdentity || !identityName.trim() || !identityEmail.trim()}
            onClick={() => void handleSaveIdentity()}
            className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white font-medium text-[11px] shrink-0 disabled:opacity-50"
          >
            {savingIdentity ? t('savingIdentity') : t('saveIdentity')}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SettingsField label={t('globalIdentityName')}>
            <input
              type="text"
              value={identityName}
              disabled={loadingIdentity}
              onChange={(e) => setIdentityName(e.target.value)}
              placeholder={t('globalIdentityNamePlaceholder')}
              className={INPUT_CLASS}
            />
          </SettingsField>
          <SettingsField label={t('globalIdentityEmail')}>
            <input
              type="email"
              value={identityEmail}
              disabled={loadingIdentity}
              onChange={(e) => setIdentityEmail(e.target.value)}
              placeholder={t('globalIdentityEmailPlaceholder')}
              className={INPUT_CLASS}
            />
          </SettingsField>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SettingsField label={t('refreshInterval')}>
          <select
            value={draft.refreshInterval}
            onChange={(e) => updateDraft('refreshInterval', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value={0}>{t('refreshOptions.disabled')}</option>
            <option value={30}>{t('refreshOptions.30s')}</option>
            <option value={60}>{t('refreshOptions.60s')}</option>
            <option value={300}>{t('refreshOptions.300s')}</option>
          </select>
        </SettingsField>

        <SettingsField label={t('autoFetchInterval')} description={t('autoFetchDesc')}>
          <select
            value={draft.autoFetchInterval}
            onChange={(e) => updateDraft('autoFetchInterval', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value={0}>{t('autoFetchOptions.disabled')}</option>
            <option value={60}>{t('autoFetchOptions.60s')}</option>
            <option value={300}>{t('autoFetchOptions.300s')}</option>
            <option value={900}>{t('autoFetchOptions.900s')}</option>
            <option value={1800}>{t('autoFetchOptions.1800s')}</option>
          </select>
        </SettingsField>
      </div>

      <SettingsField label={t('gitTimeout')} description={t('gitTimeoutHint')}>
        <select
          value={draft.gitCommandTimeoutSecs}
          onChange={(e) => updateDraft('gitCommandTimeoutSecs', Number(e.target.value))}
          className={INPUT_CLASS}
        >
          <option value={15}>{t('gitTimeoutOptions.15')}</option>
          <option value={30}>{t('gitTimeoutOptions.30')}</option>
          <option value={60}>{t('gitTimeoutOptions.60')}</option>
          <option value={120}>{t('gitTimeoutOptions.120')}</option>
        </select>
      </SettingsField>

      <SettingsToggle
        label={t('fetchPrune')}
        description={t('fetchPruneDesc')}
        checked={draft.fetchPrune}
        onChange={(checked) => updateDraft('fetchPrune', checked)}
      />

      <SettingsToggle
        label={t('defaultPullRebase')}
        description={t('defaultPullRebaseDesc')}
        checked={draft.defaultPullRebase}
        onChange={(checked) => updateDraft('defaultPullRebase', checked)}
      />

      <SettingsField label={t('protectedBranches')} description={t('protectedBranchesDesc')}>
        <BranchListInput
          value={draft.protectedBranches}
          onChange={(next) => updateDraft('protectedBranches', next)}
          placeholder="main, master, release/*"
        />
      </SettingsField>
    </div>
  );
}

interface ToolsDirsTabProps extends TabProps {
  newDir: string;
  setNewDir: (val: string) => void;
  isScanningAll: boolean;
  onAddDirectory: () => Promise<void>;
  scanIssues: ScanIssue[];
  onScanAllDirs: (retry?: ScanIssue) => Promise<void>;
}

export function ToolsDirsTab({
  draft,
  updateDraft,
  newDir,
  setNewDir,
  isScanningAll,
  scanIssues,
  onAddDirectory,
  onScanAllDirs,
}: ToolsDirsTabProps) {
  const { t } = useTranslation(['settings', 'common']);

  const handlePickCloneDir = async () => {
    const picked = await tauriApi.pickDirectory();
    if (picked) {
      updateDraft('defaultCloneDir', picked);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SettingsField label={t('settings:defaultTerminal')}>
          <select
            value={draft.defaultTerminal}
            onChange={(e) => updateDraft('defaultTerminal', e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="default">{t('settings:terminalOptions.default')}</option>
            {typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows') ? (
              <>
                <option value="wt">{t('settings:terminalOptions.wt')}</option>
                <option value="powershell">{t('settings:terminalOptions.powershell')}</option>
                <option value="git_bash">{t('settings:terminalOptions.git_bash')}</option>
                <option value="cmd">{t('settings:terminalOptions.cmd')}</option>
              </>
            ) : typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac') ? (
              <>
                <option value="iterm">{t('settings:terminalOptions.iterm')}</option>
                <option value="warp">{t('settings:terminalOptions.warp')}</option>
                <option value="ghostty">{t('settings:terminalOptions.ghostty')}</option>
              </>
            ) : (
              <>
                <option value="gnome_terminal">
                  {t('settings:terminalOptions.gnome_terminal')}
                </option>
                <option value="konsole">{t('settings:terminalOptions.konsole')}</option>
                <option value="alacritty">{t('settings:terminalOptions.alacritty')}</option>
                <option value="kitty">{t('settings:terminalOptions.kitty')}</option>
                <option value="warp">{t('settings:terminalOptions.warp')}</option>
                <option value="ghostty">{t('settings:terminalOptions.ghostty')}</option>
              </>
            )}
          </select>
        </SettingsField>

        <SettingsField label={t('settings:defaultEditor')}>
          <select
            value={draft.defaultEditor}
            onChange={(e) => updateDraft('defaultEditor', e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="vscode">{t('settings:editorOptions.vscode')}</option>
            <option value="cursor">{t('settings:editorOptions.cursor')}</option>
            <option value="zed">{t('settings:editorOptions.zed')}</option>
            <option value="idea">{t('settings:editorOptions.idea')}</option>
            <option value="system">{t('settings:editorOptions.system')}</option>
          </select>
        </SettingsField>
      </div>

      <SettingsField
        label={t('settings:defaultCloneDir')}
        description={t('settings:defaultCloneDirDesc')}
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={draft.defaultCloneDir}
            onChange={(e) => updateDraft('defaultCloneDir', e.target.value)}
            placeholder={t('settings:defaultCloneDirPlaceholder')}
            className={`${INPUT_CLASS} font-mono`}
          />
          <button
            type="button"
            onClick={() => void handlePickCloneDir()}
            className="px-3 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg font-medium flex items-center gap-1 shrink-0 text-gray-700 dark:text-gray-200"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{t('common:actions.browse')}</span>
          </button>
        </div>
      </SettingsField>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <SettingsField label={t('settings:scanDepth')}>
          <select
            value={draft.scanDepth}
            disabled={isScanningAll}
            onChange={(e) => updateDraft('scanDepth', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            {[1, 2, 3, 4, 5].map((depth) => (
              <option key={depth} value={depth}>
                {t('settings:scanDepthOption', { count: depth })}
              </option>
            ))}
          </select>
        </SettingsField>

        <SettingsToggle
          label={t('settings:autoScanOnStartup')}
          description={t('settings:autoScanOnStartupDesc')}
          checked={draft.autoScanOnStartup}
          onChange={(checked) => updateDraft('autoScanOnStartup', checked)}
        />
      </div>

      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <label className="font-semibold text-gray-700 dark:text-gray-300">
            {t('settings:scanDirectories', { count: draft.scanDirectories.length })}
          </label>
          {draft.scanDirectories.length > 0 && (
            <button
              type="button"
              onClick={() => void onScanAllDirs()}
              disabled={isScanningAll}
              className="text-teal-600 hover:text-teal-700 dark:text-teal-400 font-medium inline-flex items-center gap-1 disabled:opacity-50"
            >
              <FolderSearch className="w-3.5 h-3.5" />
              <span>{isScanningAll ? t('settings:scanning') : t('settings:scanAllNow')}</span>
            </button>
          )}
        </div>

        <ScanIssues issues={scanIssues} busy={isScanningAll} onRetry={onScanAllDirs} />

        <div className="flex gap-2">
          <input
            type="text"
            value={newDir}
            onChange={(e) => setNewDir(e.target.value)}
            placeholder={t('settings:dirPlaceholder')}
            className={`${INPUT_CLASS} font-mono`}
          />
          <button
            type="button"
            onClick={() => void onAddDirectory()}
            disabled={isScanningAll}
            className="px-3 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg font-medium flex items-center gap-1 shrink-0 text-gray-700 dark:text-gray-200"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>{newDir.trim() ? t('common:actions.add') : t('common:actions.browse')}</span>
          </button>
        </div>

        <div className="max-h-28 overflow-y-auto space-y-1">
          {draft.scanDirectories.length === 0 ? (
            <p className="text-[11px] text-gray-400 py-1.5">{t('settings:noSavedDirs')}</p>
          ) : (
            draft.scanDirectories.map((dir) => (
              <div
                key={dir}
                className="flex items-center justify-between px-2.5 py-1.5 rounded bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 font-mono text-[11px] text-gray-700 dark:text-gray-300"
              >
                <span className="truncate">{dir}</span>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft(
                      'scanDirectories',
                      draft.scanDirectories.filter((d) => d !== dir)
                    )
                  }
                  disabled={isScanningAll}
                  className="text-gray-400 hover:text-rose-600 p-0.5 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

interface WorkspaceDataTabProps extends TabProps {
  onWorkspaceImported: () => Promise<void>;
}

export function WorkspaceDataTab({
  draft,
  updateDraft,
  onWorkspaceImported,
}: WorkspaceDataTabProps) {
  const { t } = useTranslation('settings');
  const [diag, setDiag] = useState<DiagnosticsInfo | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExportingDiagnostics, setIsExportingDiagnostics] = useState(false);

  const loadDiagnostics = () => {
    void tauriApi
      .getDiagnosticsInfo()
      .then(setDiag)
      .catch(() => undefined);
  };

  useEffect(() => {
    loadDiagnostics();
  }, []);

  const handleExportBackup = async () => {
    setIsExporting(true);
    try {
      const path = await tauriApi.exportWorkspaceBundle();
      if (path) {
        toast.success(t('toast.backupExported', { path }));
      }
    } catch (e: unknown) {
      toast.error(t('toast.backupExportFailed', { error: String(e) }));
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportDiagnostics = async () => {
    setIsExportingDiagnostics(true);
    try {
      const path = await tauriApi.exportDiagnostics();
      if (path) {
        toast.success(t('toast.diagnosticsExported', { path }));
      }
    } catch (e: unknown) {
      toast.error(t('toast.diagnosticsExportFailed', { error: String(e) }));
    } finally {
      setIsExportingDiagnostics(false);
    }
  };

  const handleImportBackup = async () => {
    setIsImporting(true);
    try {
      const res = await tauriApi.importWorkspaceBundle();
      if (res) {
        await onWorkspaceImported();
        loadDiagnostics();
        toast.success(
          t('toast.backupImported', {
            imported: res.importedCount,
            total: res.totalProjects,
          })
        );
      }
    } catch (e: unknown) {
      toast.error(t('toast.backupImportFailed', { error: String(e) }));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SettingsField label={t('defaultDiffMode')}>
          <select
            value={draft.defaultDiffMode}
            onChange={(e) => updateDraft('defaultDiffMode', e.target.value as DiffViewMode)}
            className={INPUT_CLASS}
          >
            <option value="unified">{t('diffModeOptions.unified')}</option>
            <option value="split">{t('diffModeOptions.split')}</option>
          </select>
        </SettingsField>

        <SettingsField label={t('diffFontSize')}>
          <select
            value={draft.diffFontSize}
            onChange={(e) => updateDraft('diffFontSize', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            {[11, 12, 13, 14, 15, 16].map((size) => (
              <option key={size} value={size}>
                {size}px
              </option>
            ))}
          </select>
        </SettingsField>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SettingsField label={t('maxDiffLines')}>
          <select
            value={draft.maxDiffLines}
            onChange={(e) => updateDraft('maxDiffLines', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            {[1000, 3000, 5000, 10000].map((lines) => (
              <option key={lines} value={lines}>
                {t('maxDiffLinesOption', { count: lines })}
              </option>
            ))}
          </select>
        </SettingsField>

        <SettingsField label={t('commitGraphPageSize')}>
          <select
            value={draft.commitGraphPageSize}
            onChange={(e) => updateDraft('commitGraphPageSize', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            {[150, 300, 500].map((count) => (
              <option key={count} value={count}>
                {t('commitGraphPageSizeOption', { count })}
              </option>
            ))}
          </select>
        </SettingsField>
      </div>

      {/* Workspace Backup & Restore */}
      <div className="p-3.5 rounded-xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800 space-y-2.5">
        <div>
          <div className="font-semibold text-gray-800 dark:text-gray-200">
            {t('backupTitle')}
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{t('backupDesc')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleExportBackup()}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-teal-600" />
            <span>{isExporting ? t('exportingBackup') : t('exportBackup')}</span>
          </button>
          <button
            type="button"
            disabled={isImporting}
            onClick={() => void handleImportBackup()}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5 text-blue-600" />
            <span>{isImporting ? t('importingBackup') : t('importBackup')}</span>
          </button>
        </div>
      </div>

      {/* Environment Diagnostics */}
      <div className="p-3.5 rounded-xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800 space-y-2.5">
        <div className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-teal-600" />
          <span>{t('diagnosticsTitle')}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="px-2.5 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
            <div className="text-gray-400">{t('diagnosticsGitVersion')}</div>
            <div className="font-mono text-gray-800 dark:text-gray-200 mt-0.5 truncate">
              {diag?.gitVersion ?? '...'}
            </div>
          </div>
          <div className="px-2.5 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
            <div className="text-gray-400">{t('diagnosticsSshAgent')}</div>
            <div className="text-gray-800 dark:text-gray-200 mt-0.5">
              {diag
                ? diag.sshAgentActive
                  ? t('diagnosticsSshActive')
                  : t('diagnosticsSshInactive')
                : '...'}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 text-[11px]">
          <div className="min-w-0">
            <div className="text-gray-400">
              {t('diagnosticsDataDir')} ({diag?.projectCount ?? 0} {t('diagnosticsProjectCount')})
            </div>
            <div className="font-mono text-gray-700 dark:text-gray-300 truncate mt-0.5">
              {diag?.dataDir ?? '...'}
            </div>
          </div>
          <button
            type="button"
            disabled={isExportingDiagnostics}
            onClick={() => void handleExportDiagnostics()}
            className="px-2.5 py-1 rounded-md bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 font-medium inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
          >
            <Download className="w-3 h-3" />
            <span>
              {isExportingDiagnostics ? t('exportingDiagnostics') : t('exportDiagnostics')}
            </span>
          </button>
          {diag?.dataDir && (
            <button
              type="button"
              onClick={() => void tauriApi.openInFinder(diag.dataDir)}
              className="px-2.5 py-1 rounded-md bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 font-medium inline-flex items-center gap-1 shrink-0"
            >
              <FolderOpen className="w-3 h-3" />
              <span>{t('openDataDir')}</span>
            </button>
          )}
        </div>
        <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('diagnosticsExportHint')}</p>
      </div>
    </div>
  );
}
