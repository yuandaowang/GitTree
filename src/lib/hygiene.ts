export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KiB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MiB`;
  return `${(mb / 1024).toFixed(2)} GiB`;
}

/** Git runs with LC_ALL=C. Avoid suggesting fsck for a busy repository or a permission failure. */
export function isObjectError(output: string) {
  return /commit-graph|object database|missing (?:object|blob|tree|commit)|(?:could not|unable to) read [0-9a-f]{7,}|unable to parse (?:commit|object)|bad (?:tree |commit )?object|corrupt|invalid (?:sha1|sha256) pointer|object file .* is empty|packfile/i.test(output);
}

/** Summarize repeated diagnostics without modifying the output available for copying. */
export function summarizeGitError(output: string) {
  const lines = output.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const missing = output.match(/commit ([0-9a-f]{40,64}) exists in commit-graph but not in the object database/i);
  if (missing) return { missingCommit: missing[1].slice(0, 10), message: '' };
  const first = lines.find((line) => /^fatal:|^error:/i.test(line)) ?? lines[0] ?? '';
  return { missingCommit: null, message: first.length > 180 ? first.slice(0, 179) + '…' : first };
}
