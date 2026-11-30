import type { ReflogEntry } from '../types';

/** Major and minor version from `git --version` output, or null when it cannot be read. */
export function parseGitVersion(text: string): [number, number] | null {
  const match = /(\d+)\.(\d+)/.exec(text);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

/** `--force-if-includes` needs Git 2.30. Unknown versions are not reported as unsupported. */
export function lacksForceIfIncludes(gitVersion: string): boolean {
  const parsed = parseGitVersion(gitVersion);
  if (!parsed) return false;
  const [major, minor] = parsed;
  return major < 2 || (major === 2 && minor < 30);
}

const REWRITE_ACTION = /amend|rebase|reset/i;

/** True when the newest HEAD reflog entries include an amend, rebase, or reset. */
export function historyWasRewritten(entries: readonly ReflogEntry[], lookback = 10): boolean {
  return entries.slice(0, lookback).some((entry) => REWRITE_ACTION.test(`${entry.action} ${entry.message}`));
}
