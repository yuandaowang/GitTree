import { beforeEach, describe, expect, it } from 'vitest';
import {
  UPDATE_CHECK_COOLDOWN_MS,
  UPDATE_LAST_CHECK_KEY,
  getVisibleAvailableUpdate,
  isUpdateVersionSkipped,
  normalizeVersionTag,
  readSkippedUpdateVersion,
  recordUpdateCheckTimestamp,
  shouldRunAutoUpdateCheck,
  writeSkippedUpdateVersion,
} from './updater';

describe('updater helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes version prefixes consistently', () => {
    expect(normalizeVersionTag('v1.1.2')).toBe('1.1.2');
    expect(normalizeVersionTag(' V1.2.0 ')).toBe('1.2.0');
    expect(normalizeVersionTag('1.1.1')).toBe('1.1.1');
  });

  it('enforces 24h cooldown for automatic update checks', () => {
    const t0 = 1_700_000_000_000;
    expect(shouldRunAutoUpdateCheck(false, t0)).toBe(false);
    expect(shouldRunAutoUpdateCheck(true, t0)).toBe(true);

    recordUpdateCheckTimestamp(t0);
    expect(shouldRunAutoUpdateCheck(true, t0 + 1000)).toBe(false);
    expect(shouldRunAutoUpdateCheck(true, t0 + UPDATE_CHECK_COOLDOWN_MS - 1)).toBe(false);
    expect(shouldRunAutoUpdateCheck(true, t0 + UPDATE_CHECK_COOLDOWN_MS)).toBe(true);

    localStorage.setItem(UPDATE_LAST_CHECK_KEY, 'not-a-number');
    expect(shouldRunAutoUpdateCheck(true, t0)).toBe(true);
  });

  it('persists skipped version and hides matching available update only', () => {
    expect(readSkippedUpdateVersion()).toBeNull();
    expect(writeSkippedUpdateVersion('v1.1.2')).toBe('1.1.2');
    expect(readSkippedUpdateVersion()).toBe('1.1.2');
    expect(isUpdateVersionSkipped('1.1.2', 'v1.1.2')).toBe(true);

    const update112 = {
      hasUpdate: true,
      currentVersion: '1.1.1',
      latestVersion: '1.1.2',
      releaseUrl: 'https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2',
    };
    const update120 = {
      ...update112,
      latestVersion: '1.2.0',
    };

    expect(getVisibleAvailableUpdate(update112, '1.1.2')).toBeNull();
    expect(getVisibleAvailableUpdate(update120, '1.1.2')).toEqual(update120);

    expect(writeSkippedUpdateVersion(null)).toBeNull();
    expect(readSkippedUpdateVersion()).toBeNull();
    expect(getVisibleAvailableUpdate(update112, null)).toEqual(update112);
  });
});
