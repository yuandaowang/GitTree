const DEFAULT_PROTECTED_BRANCHES = ['main', 'master'];

export function parseProtectedBranches(value: unknown): string[] {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  const seen = new Set<string>();
  const branches: string[] = [];
  for (const item of source) {
    if (typeof item !== 'string') continue;
    const branch = item.trim();
    if (!branch || branch.length > 100 || seen.has(branch)) continue;
    seen.add(branch);
    branches.push(branch);
    if (branches.length >= 40) break;
  }
  return branches;
}

export function protectedBranchesOrDefault(value: unknown, present: boolean): string[] {
  return present ? parseProtectedBranches(value) : [...DEFAULT_PROTECTED_BRANCHES];
}

/** `release/*` matches `release/1.2` and does not match `release`. */
export function isProtectedBranch(branch: string, patterns: readonly string[]): boolean {
  return patterns.some((raw) => {
    const pattern = raw.trim();
    if (pattern.endsWith('/*')) {
      const prefix = pattern.slice(0, -1);
      return prefix.length > 1 && branch.startsWith(prefix);
    }
    return pattern.length > 0 && branch === pattern;
  });
}
