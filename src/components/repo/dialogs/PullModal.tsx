import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Download, X } from 'lucide-react';
import { TransferDialog } from '../../common/TransferPanel';
import { useRepoTransferring, useTransferStore } from '../../../stores/useTransferStore';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { pullSource, splitRemoteBranch } from '../../../lib/gitRemote';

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
  const task = useTransferStore((s) => s.tasks.find((item) => item.operation === 'pull' && item.path === path && !item.finished));
  const close = () => useRepoStore.getState().setActiveModal(null);
  useEscapeKey(active, close);
  if (!active || !path) return null;
  if (task) return <TransferDialog task={task} onClose={close} />;
  return <PullForm key={path} path={path} close={close} />;
}

function PullForm({ path, close }: { path: string; close: () => void }) {
  const { t } = useTranslation(['repo', 'common', 'dashboard']);
  const branches = useRepoStore((s) => s.branches);
  const remotes = useRepoStore((s) => s.remotes);
  const executing = useRepoStore((s) => s.executingCmd);
  const transferring = useRepoTransferring(path);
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
  const disabled = executing || transferring || !current || !remotes.some((r) => r.name === remote) || !branch.trim();

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    const ok = await useRepoStore.getState().doPull(remote, branch.trim(), strategy === 'rebase', strategy === 'ff');
    const state = useRepoStore.getState();
    if (ok && state.currentRepoPath === path && state.activeModal === 'pull') close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-label={t('repo:dialogs.pull.title')}
        className="w-full max-w-md rounded-2xl border border-gray-200 bg-white text-gray-700 shadow-2xl dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Download className="w-4 h-4 text-teal-600" />
            {t('repo:dialogs.pull.title')}
          </h2>
          <button type="button" onClick={close} aria-label={t('common:actions.close')} className="text-gray-400 hover:text-gray-600">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="shrink-0">{t('repo:dialogs.pull.current')}</span>
            <strong className="font-mono break-all text-teal-700 dark:text-teal-300">{current?.name ?? 'HEAD'}</strong>
          </div>
          <label className="block space-y-1.5">
            <span className="font-medium">{t('repo:dialogs.pull.remote')}</span>
            <select className={field} value={remote} disabled={!remotes.length} onChange={(event) => {
              const name = event.target.value;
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
            <BranchPicker key={remote} value={branch} options={options} onChange={(value) => setSelection({ remote, branch: value })} />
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
            <select className={field} value={strategy} onChange={(event) => setStrategy(event.target.value)}>
              <option value="ff">{t('repo:dialogs.pull.ffOnly')}</option>
              <option value="merge">{t('repo:dialogs.pull.merge')}</option>
              <option value="rebase">{t('repo:dialogs.pull.rebase')}</option>
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
            <button type="button" onClick={close} className="rounded-lg border border-gray-200 px-4 py-2 dark:border-gray-700">{t('common:actions.cancel')}</button>
            <button type="submit" disabled={disabled} className="rounded-lg bg-teal-600 px-4 py-2 text-white font-semibold hover:bg-teal-700 disabled:opacity-50">{t('repo:dialogs.pull.submit')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
