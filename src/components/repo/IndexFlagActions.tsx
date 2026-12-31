import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { tauriApi } from '../../lib/tauri';
import { confirmDialog } from '../../stores/useConfirmStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { hasActiveTransfer, useRepoTransferring } from '../../stores/useTransferStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { FlaggedFile, IndexFlag } from '../../types';
import i18n from '../../i18n';

export const flagNames = {
  skipWorktree: 'skip-worktree',
  assumeUnchanged: 'assume-unchanged',
} as const;

export async function updateIndexFlag(
  repoPath: string, path: string, flag: IndexFlag, enabled: boolean, expectedOid?: string
) {
  if (useRepoStore.getState().currentRepoPath !== repoPath) return false;
  try {
    if (hasActiveTransfer(repoPath)) throw new Error('INDEX_FLAGS_UNAVAILABLE');
    await tauriApi.setIndexFlag(repoPath, path, flag, enabled, expectedOid);
    if (useRepoStore.getState().currentRepoPath === repoPath) {
      await useRepoStore.getState().loadRepoData({ silent: true });
    }
    void useWorkspaceStore.getState().refreshSingleProjectByPath(repoPath);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    toast.error(message === 'INDEX_FLAGS_CHANGED'
      ? i18n.t('repo:indexFlags.changed')
      : message === 'INDEX_FLAGS_UNAVAILABLE'
        ? i18n.t('repo:indexFlags.unavailable')
        : i18n.t('repo:indexFlags.failed', { error: message }));
    return false;
  }
}

export function IndexFlagActions({ repoPath, file, onCleared, disabled }: {
  repoPath: string;
  file: FlaggedFile;
  onCleared: (flag: IndexFlag) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('repo');
  const [busy, setBusy] = useState(false);
  const transferring = useRepoTransferring(repoPath);
  const clear = async (flag: IndexFlag) => {
    const name = flagNames[flag];
    const title = t('indexFlags.clear', { flag: name });
    if (!await confirmDialog({
      title, confirmText: title,
      message: t('indexFlags.confirmClear', { flag: name, path: file.path }),
    })) return;
    setBusy(true);
    try {
      if (await updateIndexFlag(repoPath, file.path, flag, false, file.oid)) onCleared(flag);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {(['skipWorktree', 'assumeUnchanged'] as const).map(flag => file[flag] && (
        <button
          key={flag}
          type="button"
          title={t('indexFlags.clear', { flag: flagNames[flag] })}
          aria-label={t('indexFlags.clear', { flag: flagNames[flag] })}
          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900"
          disabled={disabled || busy || transferring}
          onClick={() => void clear(flag)}
        >
          {flagNames[flag]} <X size={12} />
        </button>
      ))}
    </div>
  );
}
