import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, normalizeAppSettings } from './settings';

describe('normalizeAppSettings', () => {
  it('clamps numeric settings and falls back for unknown enums', () => {
    const settings = normalizeAppSettings({
      scanDepth: 99,
      gitCommandTimeoutSecs: 1,
      diffFontSize: 99,
      maxDiffLines: 10,
      commitGraphPageSize: 5,
      theme: 'nope' as 'light',
      accentColor: 'nope' as 'teal',
      language: 'fr' as 'system',
      defaultDiffMode: 'side' as 'unified',
      refreshInterval: Number.NaN,
    });
    expect(settings.scanDepth).toBe(5);
    expect(settings.gitCommandTimeoutSecs).toBe(5);
    expect(settings.diffFontSize).toBe(16);
    expect(settings.maxDiffLines).toBe(500);
    expect(settings.commitGraphPageSize).toBe(50);
    expect(settings.theme).toBe('system');
    expect(settings.accentColor).toBe('teal');
    expect(settings.language).toBe('system');
    expect(settings.defaultDiffMode).toBe('unified');
    expect(settings.refreshInterval).toBe(0);
  });

  it('migrates the legacy vscode terminal choice without overwriting a chosen editor', () => {
    const migrated = normalizeAppSettings({ defaultTerminal: 'vscode' });
    expect(migrated.defaultTerminal).toBe('default');
    expect(migrated.defaultEditor).toBe('vscode');

    const kept = normalizeAppSettings({ defaultTerminal: 'vscode', defaultEditor: 'cursor' });
    expect(kept.defaultTerminal).toBe('default');
    expect(kept.defaultEditor).toBe('cursor');
  });

  it('returns defaults for an empty payload', () => {
    expect(normalizeAppSettings(null)).toEqual({
      ...DEFAULT_APP_SETTINGS,
      accentColor: 'teal',
    });
    expect(normalizeAppSettings(null).autoFetchInterval).toBe(60);
    expect(normalizeAppSettings({ autoFetchInterval: 0 }).autoFetchInterval).toBe(0);
    expect(normalizeAppSettings(null).checkUpdatesOnStartup).toBe(false);
    expect(normalizeAppSettings({ checkUpdatesOnStartup: true }).checkUpdatesOnStartup).toBe(true);
  });
});
