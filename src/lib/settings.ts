import type { AccentColor, AppSettings, LanguagePreference } from '../types';
import { protectedBranchesOrDefault } from './protectedBranch';

const ACCENT_COLOR_KEY = 'gittree.accentColor';

export const ACCENT_COLOR_PRESETS: readonly { id: AccentColor; swatchHex: string }[] = [
  { id: 'teal', swatchHex: '#0d9488' },
  { id: 'sky', swatchHex: '#0284c7' },
  { id: 'blue', swatchHex: '#2563eb' },
  { id: 'indigo', swatchHex: '#4f46e5' },
  { id: 'violet', swatchHex: '#7c3aed' },
  { id: 'emerald', swatchHex: '#059669' },
  { id: 'rose', swatchHex: '#e11d48' },
  { id: 'orange', swatchHex: '#ea580c' },
];

const VALID_ACCENT_COLORS = new Set<AccentColor>(ACCENT_COLOR_PRESETS.map((p) => p.id));

export function isAccentColor(value: unknown): value is AccentColor {
  return typeof value === 'string' && VALID_ACCENT_COLORS.has(value as AccentColor);
}

export function readStoredAccentColor(): AccentColor {
  try {
    const raw = localStorage.getItem(ACCENT_COLOR_KEY);
    if (isAccentColor(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'teal';
}

export function applyAccentColor(color: AccentColor, persistCache = true): AccentColor {
  const safeColor: AccentColor = isAccentColor(color) ? color : 'teal';
  if (typeof document !== 'undefined') {
    if (safeColor === 'teal') {
      delete document.documentElement.dataset.accent;
    } else {
      document.documentElement.dataset.accent = safeColor;
    }
  }
  if (persistCache) {
    try {
      localStorage.setItem(ACCENT_COLOR_KEY, safeColor);
    } catch {
      // ignore storage errors
    }
  }
  return safeColor;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  refreshInterval: 60,
  scanDirectories: [],
  defaultTerminal: 'default',
  theme: 'system',
  language: 'system',
  accentColor: 'teal',
  defaultEditor: 'vscode',
  defaultCloneDir: '',
  scanDepth: 3,
  autoScanOnStartup: false,
  autoFetchInterval: 60,
  fetchPrune: true,
  defaultPullRebase: false,
  gitCommandTimeoutSecs: 30,
  defaultDiffMode: 'unified',
  diffFontSize: 12,
  maxDiffLines: 3000,
  commitGraphPageSize: 300,
  confirmBeforeDiscard: true,
  protectedBranches: ['main', 'master'],
  checkUpdatesOnStartup: false,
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

  const accentColor: AccentColor = isAccentColor(merged.accentColor)
    ? merged.accentColor
    : 'teal';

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
    accentColor,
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
    protectedBranches: protectedBranchesOrDefault(
      raw?.protectedBranches,
      Boolean(raw && Object.prototype.hasOwnProperty.call(raw, 'protectedBranches'))
    ),
    checkUpdatesOnStartup: Boolean(merged.checkUpdatesOnStartup),
  };
}
