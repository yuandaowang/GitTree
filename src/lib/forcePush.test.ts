import { describe, expect, it } from 'vitest';
import type { ReflogEntry } from '../types';
import { historyWasRewritten, lacksForceIfIncludes, parseGitVersion } from './forcePush';

const entry = (action: string, message = ''): ReflogEntry => ({
  selector: 'HEAD@{0}',
  index: 0,
  commitId: 'a'.repeat(40),
  shortId: 'aaaaaaa',
  action,
  message,
  authorName: 'Tester',
  timestamp: 0,
  isDangerous: false,
});

describe('parseGitVersion', () => {
  it('reads the major and minor numbers from git --version output', () => {
    expect(parseGitVersion('git version 2.39.5 (Apple Git-154)')).toEqual([2, 39]);
    expect(parseGitVersion('git version 2.30.1.windows.1')).toEqual([2, 30]);
    expect(parseGitVersion('not installed')).toBeNull();
  });
});

describe('lacksForceIfIncludes', () => {
  it('flags only versions older than 2.30', () => {
    expect(lacksForceIfIncludes('git version 2.29.2')).toBe(true);
    expect(lacksForceIfIncludes('git version 2.30.0')).toBe(false);
    expect(lacksForceIfIncludes('git version 3.0.0')).toBe(false);
    expect(lacksForceIfIncludes('')).toBe(false);
  });
});

describe('historyWasRewritten', () => {
  it('detects an amend, rebase, or reset among the newest entries', () => {
    expect(historyWasRewritten([entry('commit (amend)')])).toBe(true);
    expect(historyWasRewritten([entry('rebase (finish)')])).toBe(true);
    expect(historyWasRewritten([entry('reset', 'moving to HEAD~1')])).toBe(true);
    expect(historyWasRewritten([entry('commit'), entry('checkout')])).toBe(false);
  });

  it('ignores rewrites older than the lookback window', () => {
    const entries = [entry('commit'), entry('commit'), entry('rebase (finish)')];
    expect(historyWasRewritten(entries, 2)).toBe(false);
  });
});
