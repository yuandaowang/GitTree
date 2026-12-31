import { describe, expect, it } from 'vitest';
import { mergeScanIssues, safeDirectoryCommand } from './scanIssues';

describe('scan recovery', () => {
  it('only offers a single literal safe.directory entry for a verified absolute path', () => {
    expect(safeDirectoryCommand('D:/代码/My Project')).toBe(
      "git config --global --add safe.directory 'D:/代码/My Project'"
    );
    for (const unsafe of [undefined, '', '*', 'relative', '/repos/*', "/a'b", '/a\nb', '/\u202Ebad', '/$(echo hi)']) {
      expect(safeDirectoryCommand(unsafe)).toBeNull();
    }
  });

  it('deduplicates overlapping roots and replaces a retried failure with the latest reason', () => {
    const issue = { path: '/work/group', reason: 'permissionDenied', retryDepth: 1 } as const;
    const deeper = { ...issue, retryDepth: 3 };
    const issues = mergeScanIssues([issue, deeper, issue], []);
    expect(issues).toEqual([deeper]);
    const nowMissing = { ...deeper, reason: 'missing' } as const;
    const other = { ...issue, path: '/work/other' };
    expect(mergeScanIssues([nowMissing], [...issues, other], deeper)).toEqual([nowMissing, other]);
  });
});
