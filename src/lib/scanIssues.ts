import type { ScanIssue } from '../types';

export function isRepositoryIssue(issue: ScanIssue) {
  return ['ownership', 'invalidMetadata', 'openFailed'].includes(issue.reason);
}

export function mergeScanIssues(incoming: ScanIssue[], current: ScanIssue[], retry?: ScanIssue) {
  // Configured roots can overlap. Keep the largest remaining depth for a directory retry.
  const merged = new Map<string, ScanIssue>();
  const candidates = retry
    ? current.flatMap((issue) => issue === retry ? incoming : [issue])
    : incoming;
  for (const issue of candidates) {
    const key = issue.reason + ':' + issue.path;
    if ((merged.get(key)?.retryDepth ?? -1) < issue.retryDepth) merged.set(key, issue);
  }
  return [...merged.values()];
}

export function safeDirectoryCommand(path?: string) {
  // Paths come from disk. Only offer a literal single argument for PowerShell and POSIX
  // shells, never a safe.directory wildcard, pasted control character or shell expression.
  if (!path || !/^(?:\/|[A-Za-z]:\/)/.test(path) || /[^\p{L}\p{M}\p{N} /_.:()+@,-]/u.test(path)) {
    return null;
  }
  return "git config --global --add safe.directory '" + path + "'";
}
