import type { AppSettings, LanguagePreference } from '../types';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  refreshInterval: 60,
  scanDirectories: [],
  defaultTerminal: 'default',
  theme: 'system',
  language: 'system',
  defaultEditor: 'vscode',
  defaultCloneDir: '',
  scanDepth: 3,
  autoScanOnStartup: false,
  autoFetchInterval: 0,
  fetchPrune: true,
  defaultPullRebase: false,
  gitCommandTimeoutSecs: 30,
  defaultDiffMode: 'unified',
  diffFontSize: 12,
  maxDiffLines: 3000,
  commitGraphPageSize: 300,
  confirmBeforeDiscard: true,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeAppSettings(
  raw?: Partial<AppSettings> | null,
  fallbackLanguage?: LanguagePreference
): AppSettings {
  const merged = { ...DEFAULT_APP_SETTINGS, ...(raw ?? {}) };
  const lang: LanguagePreference =
    merged.language === 'zh-CN' || merged.language === 'en-US' || merged.language === 'system'
      ? merged.language
      : fallbackLanguage ?? 'system';

  const theme =
    merged.theme === 'light' || merged.theme === 'dark' || merged.theme === 'system'
      ? merged.theme
      : 'system';

  let defaultTerminal = merged.defaultTerminal || 'default';
  let defaultEditor = merged.defaultEditor || 'vscode';
  if (defaultTerminal === 'vscode') {
    defaultTerminal = 'default';
    if (!raw?.defaultEditor) {
      defaultEditor = 'vscode';
    }
  }

  return {
    ...merged,
    language: lang,
    theme,
    defaultTerminal,
    defaultEditor,
    defaultCloneDir: (merged.defaultCloneDir ?? '').trim(),
    scanDirectories: Array.isArray(merged.scanDirectories) ? merged.scanDirectories : [],
    scanDepth: clampInt(merged.scanDepth, DEFAULT_APP_SETTINGS.scanDepth, 1, 5),
    autoScanOnStartup: Boolean(merged.autoScanOnStartup),
    refreshInterval: Math.max(0, Number(merged.refreshInterval) || 0),
    autoFetchInterval: Math.max(0, Number(merged.autoFetchInterval) || 0),
    fetchPrune: merged.fetchPrune ?? true,
    defaultPullRebase: Boolean(merged.defaultPullRebase),
    gitCommandTimeoutSecs: clampInt(
      merged.gitCommandTimeoutSecs,
      DEFAULT_APP_SETTINGS.gitCommandTimeoutSecs,
      5,
      300
    ),
    defaultDiffMode: merged.defaultDiffMode === 'split' ? 'split' : 'unified',
    diffFontSize: clampInt(merged.diffFontSize, DEFAULT_APP_SETTINGS.diffFontSize, 11, 16),
    maxDiffLines: clampInt(merged.maxDiffLines, DEFAULT_APP_SETTINGS.maxDiffLines, 500, 20000),
    commitGraphPageSize: clampInt(
      merged.commitGraphPageSize,
      DEFAULT_APP_SETTINGS.commitGraphPageSize,
      50,
      1000
    ),
    confirmBeforeDiscard: merged.confirmBeforeDiscard ?? true,
  };
}
