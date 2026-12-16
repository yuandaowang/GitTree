import toast from 'react-hot-toast';
import i18n from '../i18n';
import { confirmDialogChoice } from '../stores/useConfirmStore';
import { tauriApi } from './tauri';
import type { Project } from '../types';

export async function confirmProjectRemoval(
  project: Pick<Project, 'id' | 'name' | 'localPath'>,
  remove: (id: string, deleteFiles: boolean, target?: number) => Promise<void>
) {
  const target = await tauriApi.prepareProjectRemoval(project.id).catch((error) => ({
    kind: 'unavailable' as const,
    message: String(error),
  }));
  const directory = 'rid' in target ? target : undefined;
  try {
    const path = directory?.path ?? project.localPath;
    const choice = await confirmDialogChoice({
      title: i18n.t('dashboard:card.removeTooltip'),
      message: i18n.t('dashboard:card.confirmRemove', { name: project.name, path }),
      confirmText: i18n.t('common:actions.remove'),
      checkedConfirmText: i18n.t('dashboard:card.removeAndDelete'),
      checkboxLabel: target.kind === 'missing'
        ? undefined
        : i18n.t(target.kind === 'repository' ? 'dashboard:card.deleteLocalFiles' : 'dashboard:card.deleteLocalFolder'),
      checkboxDisabled: !directory,
      checkboxHint: target.kind === 'unavailable'
        ? i18n.t('dashboard:card.deleteUnavailable', { error: target.message })
        : i18n.t('dashboard:card.deleteLocalFilesHint'),
    });
    if (choice.confirmed) {
      const rid = choice.checked ? directory?.rid : undefined;
      await remove(project.id, rid !== undefined, rid);
    }
  } finally {
    if (directory) await tauriApi.releaseRemovalTarget(directory.rid);
  }
}

type RemovalResult = 'removed' | 'removedWithFiles' | 'cancelled' | 'incomplete';

export async function removeProjectWithRecovery(
  projectId: string,
  path: string,
  deleteLocalFiles: boolean,
  removalTarget?: number
): Promise<RemovalResult> {
  let retryFolder: number | undefined;
  try {
    for (;;) {
      try {
        await tauriApi.deleteProject(projectId, deleteLocalFiles, retryFolder ?? removalTarget);
        return deleteLocalFiles ? 'removedWithFiles' : 'removed';
      } catch (error) {
        if (!deleteLocalFiles || !error || typeof error !== 'object' || !('kind' in error)) {
          throw error;
        }
        if (error.kind === 'changed') {
          toast.error(i18n.t('dashboard:toast.removalTargetChanged', { path }));
          return 'cancelled';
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
        if (retryFolder !== undefined) await tauriApi.releaseRemovalTarget(retryFolder);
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
    if (retryFolder !== undefined) await tauriApi.releaseRemovalTarget(retryFolder);
  }
}
