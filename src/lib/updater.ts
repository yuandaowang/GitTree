import type { UpdateCheckResult } from '../types';

export const UPDATE_LAST_CHECK_KEY = 'gittree.updateLastCheckAt';
export const UPDATE_SKIPPED_VERSION_KEY = 'gittree.skippedUpdateVersion';
export const UPDATE_CHECK_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function normalizeVersionTag(version: string): string {
  return version.trim().replace(/^[vV]/, '');
}

export function readLastUpdateCheckAt(): number | null {
  try {
    const raw = localStorage.getItem(UPDATE_LAST_CHECK_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function recordUpdateCheckTimestamp(nowMs = Date.now()): void {
  try {
    localStorage.setItem(UPDATE_LAST_CHECK_KEY, String(nowMs));
  } catch {
    // ignore storage errors
  }
}

export function shouldRunAutoUpdateCheck(enabled: boolean, nowMs = Date.now()): boolean {
  if (!enabled) return false;
  const lastChecked = readLastUpdateCheckAt();
  if (lastChecked === null) return true;
  if (nowMs < lastChecked) return true;
  return nowMs - lastChecked >= UPDATE_CHECK_COOLDOWN_MS;
}

export function readSkippedUpdateVersion(): string | null {
  try {
    const raw = localStorage.getItem(UPDATE_SKIPPED_VERSION_KEY);
    if (!raw) return null;
    const normalized = normalizeVersionTag(raw);
    return normalized || null;
  } catch {
    return null;
  }
}

export function writeSkippedUpdateVersion(version: string | null): string | null {
  const normalized = version ? normalizeVersionTag(version) : '';
  try {
    if (normalized) {
      localStorage.setItem(UPDATE_SKIPPED_VERSION_KEY, normalized);
    } else {
      localStorage.removeItem(UPDATE_SKIPPED_VERSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return normalized || null;
}

export function isUpdateVersionSkipped(version: string, skippedVersion: string | null): boolean {
  if (!skippedVersion) return false;
  return normalizeVersionTag(version) === normalizeVersionTag(skippedVersion);
}

export function getVisibleAvailableUpdate(
  info: UpdateCheckResult | null,
  skippedVersion: string | null
): UpdateCheckResult | null {
  if (!info || !info.hasUpdate) return null;
  if (isUpdateVersionSkipped(info.latestVersion, skippedVersion)) return null;
  return info;
}
