import { useState } from 'react';
import { ArrowDown, ArrowUp, FileDiff, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { tauriApi } from '../../lib/tauri';
import { confirmDialogChoice } from '../../stores/useConfirmStore';
import { refreshAfterCardSync, useRepoStore } from '../../stores/useRepoStore';
import { hasActiveTransfer, useRepoTransferring } from '../../stores/useTransferStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Project } from '../../types';
import { Tooltip } from '../common/Tooltip';

type Direction = 'push' | 'pull';

export function CardGitActions({ project, inert }: { project: Project; inert: boolean }) {
  const { t } = useTranslation(['dashboard', 'common', 'repo']);
  const [pending, setPending] = useState<Direction | null>(null);
  const busy = useRepoTransferring(project.localPath);
  const status = project.gitStatus;
  const localBranch = status?.currentBranch;
  const upstream = status?.upstream;
  const head = status?.lastCommitShortId;
  const ahead = status?.unpushedCommits ?? 0;
  const behind = status?.behindCommits ?? 0;
  const changes = status?.uncommittedFiles ?? 0;
  const blocked = !project.trusted ? t('repo:trust.blocked')
    : busy || pending ? t('common:transfer.busy')
    : status?.repoState || status?.conflictedFiles ? t('dashboard:card.sync.inProgress')
    : status && 'upstreamRewrite' in status && status.upstreamRewrite ? t('dashboard:card.sync.rewritten')
    : !localBranch || !head ? t('dashboard:card.sync.refresh') : '';

  const sync = async (direction: Direction) => {
    if (inert || blocked || !localBranch || !upstream || !head) return;
    const push = direction === 'push';
    const rebase = !push && !changes && useWorkspaceStore.getState().settings.defaultPullRebase;
    const route = push ? `${localBranch} → ${upstream}` : `${upstream} → ${localBranch}`;
    const ffLabel = t('dashboard:card.sync.ffOnly');
    const rebaseLabel = t('dashboard:card.sync.rebase');
    const note = changes ? t(push ? 'dashboard:card.sync.pushDirty' : 'dashboard:card.sync.pullDirty') : '';
    const count = push ? ahead : behind;
    const summary = count ? t(push ? 'dashboard:card.sync.outgoing' : 'dashboard:card.sync.incoming', { count })
      : t(push ? 'dashboard:card.sync.noOutgoing' : 'dashboard:card.sync.checkRemote');
    const choice = await confirmDialogChoice({
      title: t(push ? 'dashboard:card.sync.confirmPush' : 'dashboard:card.sync.confirmPull', { name: project.name }),
      message: [route, summary, note].filter(Boolean).join('\n\n'),
      confirmText: push ? t('dashboard:card.quickPushBtn') : rebase ? rebaseLabel : ffLabel,
      alternativeText: push || changes ? undefined : rebase ? ffLabel : rebaseLabel,
    });
    if (!choice.confirmed && !choice.alternative) return;
    if (hasActiveTransfer(project.localPath)) {
      toast.error(t('common:transfer.busy'));
      return;
    }
    setPending(direction);
    const useRebase = choice.alternative ? !rebase : rebase;
    const mode = push ? 'push' : useRebase ? 'rebase' : 'ffOnly';
    const failure = push ? 'dashboard:toast.quickPushFailed' : 'dashboard:toast.quickPullFailed';
    try {
      const res = await tauriApi.syncFromCard(project.localPath, { mode, localBranch, upstream, head });
      if (res.transferNotice && !res.success) toast(res.transferNotice);
      else if (res.success) {
        toast.success(res.transferNotice ?? t(push ? 'dashboard:toast.quickPushDone' : 'dashboard:toast.quickPullDone', { name: project.name }));
      } else toast.error(t(failure, { error: res.stderr || res.stdout }));
    } catch (err) {
      toast.error(String(err) === 'CARD_SYNC_CHANGED'
        ? t('dashboard:card.sync.changed')
        : t(failure, { error: String(err) }));
    } finally {
      // Even a failed pull may have updated remote refs or left conflicts.
      refreshAfterCardSync(project.localPath);
      setPending(null);
    }
  };

  const openChanges = () => {
    const repo = useRepoStore.getState();
    repo.setRepoPath(project.localPath);
    repo.setViewMode('status');
    useWorkspaceStore.getState().openRepoTab(project);
  };

  return (
    <div className="flex items-center gap-0.5 shrink-0" data-no-drag="true"
      onDoubleClick={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      {status?.hasRemote && upstream ? (
        <>
          <CountButton Icon={ArrowUp} count={ahead} loading={pending === 'push'}
            label={t('dashboard:card.aheadTooltip', { count: ahead, upstream })}
            reason={blocked || (behind ? t('dashboard:card.sync.pullFirst') : '')}
            inert={inert} onClick={() => void sync('push')} />
          <CountButton Icon={ArrowDown} count={behind} loading={pending === 'pull'}
            label={t('dashboard:card.behindTooltip', { count: behind, upstream })}
            reason={blocked} inert={inert} onClick={() => void sync('pull')} />
        </>
      ) : <span className="px-1 text-[10px] font-medium text-gray-400">{t('common:status.notConnected')}</span>}
      <CountButton Icon={FileDiff} count={changes} label={t('dashboard:card.uncommittedTooltip', { count: changes })}
        inert={inert} onClick={openChanges} />
    </div>
  );
}

function CountButton({ Icon, count, label, loading, reason, inert, onClick }: {
  Icon: typeof ArrowUp;
  count: number;
  label: string;
  loading?: boolean;
  reason?: string;
  inert: boolean;
  onClick: () => void;
}) {
  const color = !count ? 'text-gray-500 dark:text-gray-400'
    : Icon === FileDiff ? 'text-rose-600 dark:text-rose-400 font-bold'
    : 'text-amber-600 dark:text-amber-400 font-bold';
  return (
    <Tooltip content={<span className="block max-w-xs whitespace-normal break-words">{reason || label}</span>}>
      <button type="button" aria-label={label} aria-busy={loading} disabled={inert || !!reason}
        onClick={onClick} className={`inline-flex items-center justify-center gap-0.5 rounded-md h-6 px-1.5 font-mono text-[11px] transition-colors enabled:cursor-pointer enabled:hover:bg-teal-50 enabled:hover:text-teal-700 dark:enabled:hover:bg-teal-950/70 dark:enabled:hover:text-teal-300 focus-visible:outline-2 focus-visible:outline-teal-600 disabled:opacity-60 ${color}`}>
        {loading ? <LoaderCircle className="w-3 h-3 animate-spin" /> : <Icon className="w-3 h-3" />}
        <span>{count}</span>
      </button>
    </Tooltip>
  );
}
