import { describe, expect, it } from 'vitest';
import { isProtectedBranch, parseProtectedBranches, protectedBranchesOrDefault } from './protectedBranch';

describe('protected branches', () => {
  it('matches exact names and a trailing wildcard', () => {
    const patterns = ['main', 'master', 'release/*'];
    expect(isProtectedBranch('main', patterns)).toBe(true);
    expect(isProtectedBranch('release/1.2', patterns)).toBe(true);
    expect(isProtectedBranch('release', patterns)).toBe(false);
    expect(isProtectedBranch('feature/main', patterns)).toBe(false);
  });

  it('uses the default list only when the setting is absent', () => {
    expect(protectedBranchesOrDefault(undefined, false)).toEqual(['main', 'master']);
    expect(parseProtectedBranches(' main, main, release/* ')).toEqual(['main', 'release/*']);
    expect(protectedBranchesOrDefault([], true)).toEqual([]);
  });
});
