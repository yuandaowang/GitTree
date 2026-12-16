import toast from 'react-hot-toast';
import i18n from '../i18n';
import { confirmDialogChoice } from '../stores/useConfirmStore';
import { tauriApi } from './tauri';

type RemovalResult = 'removed' | 'removedWithFiles' | 'cancelled' | 'incomplete';

export async function removeProjectWithRecovery(
  projectId: string,
  path: string,
  deleteLocalFiles: boolean
): Promise<RemovalResult> {
  let retryFolder: number | undefined;
  try {
    for (;;) {
      try {
        await tauriApi.deleteProject(projectId, deleteLocalFiles, retryFolder);
        return deleteLocalFiles ? 'removedWithFiles' : 'removed';
      } catch (error) {
        if (!deleteLocalFiles || !error || typeof error !== 'object' || !('kind' in error)) {
          throw error;
        }
        if (error.kind === 'inUse') {
          const choice = await confirmDialogChoice({
            title: i18n.t('dashboard:card.folderInUse'),
            message: i18n.t('dashboard:card.folderInUseHint', { path }),
            confirmText: i18n.t('dashboard:card.retryDelete'),
            danger: true,
          });
          if (!choice.confirmed) return 'cancelled';
          continue;
        }

        const message = 'message' in error ? String(error.message) : '';
        if (error.kind === 'incomplete') {
          toast.error(i18n.t('dashboard:toast.removeIncomplete', { path, error: message }), {
            duration: Infinity,
          });
          return 'incomplete';
        }
        if (error.kind !== 'emptyFolder' || !('rid' in error) || typeof error.rid !== 'number') {
          throw error;
        }
        if (retryFolder !== undefined) await tauriApi.releaseEmptyFolder(retryFolder);
        retryFolder = error.rid;
        const choice = await confirmDialogChoice({
          title: i18n.t('dashboard:card.emptyFolderLeft'),
          message: i18n.t('dashboard:card.emptyFolderHint', { path, error: message }),
          confirmText: i18n.t('dashboard:card.retryEmpty'),
          alternativeText: i18n.t('dashboard:card.removeOnly'),
          danger: true,
        });
        if (choice.alternative) {
          await tauriApi.deleteProject(projectId, false);
          return 'removed';
        }
        if (!choice.confirmed) return 'incomplete';
      }
    }
  } finally {
    if (retryFolder !== undefined) await tauriApi.releaseEmptyFolder(retryFolder);
  }
}
