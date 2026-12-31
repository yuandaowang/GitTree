import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Download, X } from 'lucide-react';
import { TransferDialog } from '../../common/TransferPanel';
import { useRepoTransferring, useTransferStore } from '../../../stores/useTransferStore';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { pullSource, splitRemoteBranch } from '../../../lib/gitRemote';
import { confirmDialog } from '../../../stores/useConfirmStore';
import type { PullBlockage, StashBeforePull } from '../../../types';
import { PullBlockers } from './PullBlockers';

const field = 'w-full h-9 px-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-teal-500';

function BranchPicker({ value, options, onChange }: {
  value: string;
  options: string[];
  onChange: (branch: string) => void;
}) {
  const { t } = useTranslation('repo');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const matches = options.filter((name) => name.toLowerCase().includes(filter.toLowerCase()));
  const expanded = open && matches.length > 0;
  const choose = (name: string) => {
    onChange(name);
    setOpen(false);
    setFilter('');
    setActive(-1);
  };
  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, expanded, id]);

  return (
    <div className="relative">
      <input
        ref={input}
        role="combobox"
        aria-label={t('dialogs.pull.branch')}
        aria-controls={id}
        aria-expanded={expanded}
        aria-autocomplete="list"
        aria-activedescendant={expanded && matches[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={value}
        placeholder={t('dialogs.pull.search')}
        onFocus={(event) => {
          event.target.select();
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          setFilter('');
          setActive(-1);
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setFilter(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            setActive(event.key === 'ArrowDown' ? Math.min(active + 1, matches.length - 1) : Math.max(active - 1, 0));
          } else if (event.key === 'Enter' && expanded && matches[active]) {
            event.preventDefault();
            choose(matches[active]);
          }
        }}
        className={`${field} pr-8 font-mono`}
      />
      <button type="button" tabIndex={-1} aria-label={t('dialogs.pull.search')}
        className="absolute right-0 inset-y-0 px-2.5 text-gray-500"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          input.current?.focus();
          setFilter('');
          setOpen(!open);
        }}
      >
        <ChevronDown className="w-4 h-4" />
      </button>
      {expanded && (
        <ul id={id} role="listbox" className="absolute top-full mt-1 w-full max-h-44 overflow-auto z-10 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg py-1">
          {matches.map((name, index) => (
            <li key={name} id={`${id}-${index}`} role="option" aria-selected={name === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(name)}
              className={`px-3 py-2 cursor-pointer font-mono break-all hover:bg-gray-100 dark:hover:bg-gray-800 ${active === index || name === value ? 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950' : ''}`}
            >
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PullModal() {
  const path = useRepoStore((s) => s.currentRepoPath);
  const active = useRepoStore((s) => s.activeModal === 'pull');
  const localBranch = useRepoStore((s) => s.branches.find((b) => b.isCurrent && !b.isRemote)?.name);
  const close = () => useRepoStore.getState().setActiveModal(null);
  useEscapeKey(active, close);
  if (!active || !path) return null;
  return <PullForm key={JSON.stringify([path, localBranch])} path={path} close={close} />;
}

function PullForm({ path, close }: { path: string; close: () => void }) {
  const { t } = useTranslation(['repo', 'common', 'dashboard']);
  const branches = useRepoStore((s) => s.branches);
  const remotes = useRepoStore((s) => s.remotes);
  const executing = useRepoStore((s) => s.executingCmd);
  const transferring = useRepoTransferring(path);
  const task = useTransferStore((s) => s.tasks.find((item) => item.operation === 'pull' && item.path === path && !item.finished));
  const [blocked, setBlocked] = useState<PullBlockage | null>(null);
  const [pending, setPending] = useState(false);
  const recovery = blocked?.stash;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const current = branches.find((b) => b.isCurrent && !b.isRemote);
  const source = pullSource(current, remotes);
  const [selection, setSelection] = useState<typeof source | null>(null);
  const { remote, branch } = selection ?? source;
  const [strategy, setStrategy] = useState(() => useWorkspaceStore.getState().settings.defaultPullRebase ? 'rebase' : 'ff');
  const options = branches.flatMap((b) => {
    const ref = b.isRemote && splitRemoteBranch(b.name, remotes);
    return ref && ref.remote === remote ? [ref.branch] : [];
  });
  const tracked = current?.upstream === `${remote}/${branch}`;
  const rewritten = useWorkspaceStore((s) => {
    const status = s.projects.find((p) => p.localPath === path)?.gitStatus;
    return tracked && status?.upstreamRewrite && status.currentBranch === current?.name &&
      status.upstream === current?.upstream;
  });
  const disabled = pending || executing || transferring || !current || !remotes.some((r) => r.name === remote) || !branch.trim();

  // Keep the form mounted while the transfer dialog is visible so a failed
  // pull keeps its source and strategy, including a manually typed ref.
  if (task) return <TransferDialog task={task} onClose={close} />;

  const submit = async (stash?: StashBeforePull) => {
    if (disabled) return;
    if (stash && !await confirmDialog({
      title: t('repo:pullRecovery.stash'),
      message: t(stash.includeUntracked ? 'repo:pullRecovery.confirmAll' : 'repo:pullRecovery.confirmTracked'),
      confirmText: t('repo:pullRecovery.stash'),
    })) return;
    const state = useRepoStore.getState();
    if (!mounted.current || state.currentRepoPath !== path || state.activeModal !== 'pull') return;
    setPending(true);
    setSelection({ remote, branch: branch.trim() });
    try {
      const args = [remote, branch.trim(), strategy === 'rebase', strategy === 'ff'] as const;
      const result = await (stash ? state.doPull(...args, stash) : state.doPull(...args));
      if (!mounted.current) return;
      if (result === true) close();
      else setBlocked(result || null);
    } finally {
      setPending(false);
    }
  };

  const review = (filePath?: string) => {
    const state = useRepoStore.getState();
    if (state.currentRepoPath !== path) return;
    close();
    state.setViewMode('status');
    const file = state.files.find(f => f.path === filePath);
    if (file) void state.selectFile(file.path, file.isStaged);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-label={t('repo:dialogs.pull.title')}
        className="w-full max-w-md max-h-full flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white text-gray-700 shadow-2xl dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Download className="w-4 h-4 text-teal-600" />
            {t('repo:dialogs.pull.title')}
          </h2>
          <button type="button" onClick={close} aria-label={t('common:actions.close')} className="text-gray-400 hover:text-gray-600">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={event => { event.preventDefault(); void submit(); }} className="flex flex-col min-h-0 text-xs">
          <fieldset disabled={pending} className="min-w-0 min-h-0 overflow-y-auto p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <span className="shrink-0">{t('repo:dialogs.pull.current')}</span>
            <strong className="font-mono break-all text-teal-700 dark:text-teal-300">{current?.name ?? 'HEAD'}</strong>
          </div>
          <label className="block space-y-1.5">
            <span className="font-medium">{t('repo:dialogs.pull.remote')}</span>
            <select className={field} value={remote} disabled={!remotes.length} onChange={(event) => {
              const name = event.target.value;
              setBlocked(null);
              setSelection({ remote: name, branch: name === source.remote ? source.branch : current?.name ?? '' });
            }}>
              {!remotes.length && <option value="">{t('dashboard:toast.noRemote')}</option>}
              {remotes.map((r) => <option key={r.name} value={r.name}>{r.name} · {r.url}</option>)}
            </select>
          </label>
          <div className="space-y-1.5">
            <div className="flex justify-between font-medium">
              {t('repo:dialogs.pull.branch')}
              {tracked && <span className="text-teal-600 dark:text-teal-400">{t('repo:dialogs.pull.tracked')}</span>}
            </div>
            <BranchPicker key={remote} value={branch} options={options} onChange={(value) => {
              setBlocked(null);
              setSelection({ remote, branch: value });
            }} />
          </div>
          {rewritten && (
            <div className="flex justify-between gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              <strong>{t('repo:remoteReset.rewritten')}</strong>
              <button type="button" className="font-semibold underline"
                onClick={() => useRepoStore.getState().openRemoteReset(`${remote}/${branch}`)}>
                {t('repo:remoteReset.review')}
              </button>
            </div>
          )}
          <label className="block space-y-1.5">
            <span className="font-medium">{t('repo:dialogs.pull.strategy')}</span>
            <select className={field} value={strategy} onChange={(event) => {
              setBlocked(null);
              setStrategy(event.target.value);
            }}>
              <option value="ff">{t('repo:dialogs.pull.ffOnly')}</option>
              <option value="merge">{t('repo:dialogs.pull.merge')}</option>
              <option value="rebase">{t('repo:dialogs.pull.rebase')}</option>
            </select>
          </label>
          {blocked && <PullBlockers repoPath={path} blockage={blocked} onChange={setBlocked} review={review} />}
          </fieldset>
          <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-gray-100 dark:border-gray-800">
            {blocked ? (
              <button type="button" onClick={() => review()} className="mr-auto text-teal-700 dark:text-teal-400 font-medium">
                {t('repo:pullRecovery.review')}
              </button>
            ) : (
              <button type="button" onClick={close} className="rounded-lg border border-gray-200 px-4 py-2 dark:border-gray-700">{t('common:actions.cancel')}</button>
            )}
            <button type="submit" disabled={disabled}
              className={`rounded-lg px-4 py-2 font-semibold disabled:opacity-50 ${recovery ? 'border border-gray-200 dark:border-gray-700' : 'bg-teal-600 text-white hover:bg-teal-700'}`}>
              {blocked ? t('repo:pullRecovery.retry') : t('repo:dialogs.pull.submit')}
            </button>
            {recovery && (
              <button type="button" disabled={disabled} onClick={() => void submit(recovery)}
                className="rounded-lg bg-teal-600 px-4 py-2 text-white font-semibold hover:bg-teal-700 disabled:opacity-50">
                {t('repo:pullRecovery.stash')}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
