import { Channel, invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import i18n from '../i18n';
import type { GitExecResult, Project } from '../types';

type Operation =
  | 'push'
  | 'push_tag'
  | 'pull'
  | 'fetch_interactive'
  | 'clone'
  | 'submodule_add'
  | 'submodule_update';
type Target = { remote: string; branch: string; oid: string };
type Status =
  | 'queued'
  | 'running'
  | 'cancelling'
  | 'checking'
  | 'done'
  | 'verified'
  | 'unknown'
  | 'different'
  | 'failed'
  | 'cancelled';

export class CloneCancelled extends Error {}

export interface Transfer {
  id: number;
  channelId?: number;
  path: string;
  operation: Operation;
  status: Status;
  started: number;
  lastActivity: number;
  finished?: number;
  phase:
    | 'starting'
    | 'enumerating'
    | 'counting'
    | 'compressing'
    | 'writing'
    | 'receiving'
    | 'resolving'
    | 'checkout'
    | 'waiting'
    | 'remote';
  percent?: number;
  detail?: string;
  lines: string[];
  target?: Target;
  destination?: string;
}

export const useTransferStore = create<{ tasks: Transfer[] }>(() => ({ tasks: [] }));

export function hasActiveTransfer(path: string | null | undefined): boolean {
  if (!path) return false;
  return useTransferStore.getState().tasks.some((task) => task.path === path && !task.finished);
}

export function useRepoTransferring(path: string | null | undefined): boolean {
  return useTransferStore((s) =>
    Boolean(path && s.tasks.some((task) => task.path === path && !task.finished))
  );
}

function patch(id: number, changes: Partial<Transfer>) {
  useTransferStore.setState(({ tasks }) => ({
    tasks: tasks.map((task) => (task.id === id ? { ...task, ...changes } : task)),
  }));
}

export function clearFinished() {
  useTransferStore.setState(({ tasks }) => ({ tasks: tasks.filter((task) => !task.finished) }));
}

export function isIdle(task: Transfer, now: number, initialSeconds: number) {
  return (
    task.status === 'running' && now - task.lastActivity >= (task.lines.length ? 120 : initialSeconds) * 1000
  );
}

export function keepWaiting(id: number) {
  patch(id, { lastActivity: Date.now() });
}

// Queue before allocating an IPC channel. Cancelling a queued transfer must
// never start Git or trigger a remote verification.
const waiting = new Map<number, (start: boolean) => void>();
const maxConcurrent = 4;
let inUse = 0;
let nextId = 0;

function releaseSlot() {
  const next = waiting.entries().next().value;
  if (!next) {
    inUse--;
    return;
  }
  waiting.delete(next[0]);
  next[1](true);
}

export async function cancelTransfer(id: number) {
  const queued = waiting.get(id);
  if (queued) {
    waiting.delete(id);
    queued(false);
    return;
  }
  const task = useTransferStore.getState().tasks.find((item) => item.id === id);
  if (!task || (task.status !== 'running' && task.status !== 'checking')) return;
  const previousStatus = task.status;
  patch(id, { status: 'cancelling' });
  try {
    if (!(await invoke<boolean>('cancel_git_transfer', { id: task.channelId })))
      throw new Error('Task no longer active');
  } catch {
    if (useTransferStore.getState().tasks.some((t) => t.id === id && t.status === 'cancelling')) {
      patch(id, { status: previousStatus });
    }
  }
}

const phases: Record<string, Transfer['phase']> = {
  'Enumerating objects': 'enumerating',
  'Counting objects': 'counting',
  'Compressing objects': 'compressing',
  'Writing objects': 'writing',
  'Receiving objects': 'receiving',
  'Resolving deltas': 'resolving',
  'Updating files': 'checkout',
};

export function parseProgress(line: string): Partial<Transfer> {
  const match = /^(remote: )?([^:]+):\s*(?:(\d{1,3})%\s*)?(.*)$/.exec(line);
  if (!match) return {};
  const phase = Object.prototype.hasOwnProperty.call(phases, match[2]) ? phases[match[2]] : undefined;
  if (!phase) return match[1] ? { phase: 'remote', percent: undefined, detail: undefined } : {};
  const percent = match[3] ? Number(match[3]) : undefined;
  if (phase === 'writing' && percent === 100 && match[4].endsWith('done.')) {
    return { phase: 'waiting', percent: undefined, detail: undefined };
  }
  return { phase, percent, detail: match[4].replace(/, done\.$/, '') };
}

function receive(id: number, line: string) {
  const task = useTransferStore.getState().tasks.find((t) => t.id === id);
  if (!task || task.status !== 'running') return;
  patch(id, {
    ...parseProgress(line),
    lastActivity: Date.now(),
    lines: [...task.lines.slice(-79), line],
  });
}

async function verify(
  id: number,
  repoPath: string,
  target: Target,
  timeoutSecs?: number
): Promise<'verified' | 'different' | 'unknown'> {
  const progress = new Channel<string>();
  patch(id, { status: 'checking', channelId: progress.id, target, finished: undefined });
  const match = await invoke<boolean | null>('git_check_push', {
    repoPath,
    target,
    progress,
    ...(timeoutSecs !== undefined ? { timeoutSecs } : {}),
  }).catch(() => null);
  const status: 'verified' | 'different' | 'unknown' =
    match === true ? 'verified' : match === false ? 'different' : 'unknown';
  patch(id, { status, finished: Date.now() });
  return status;
}

export async function recheck(task: Transfer) {
  if (!task.target || hasActiveTransfer(task.path)) return false;
  return (await verify(task.id, task.path, task.target)) === 'verified';
}

type Args = {
  repoPath?: string;
  targetDir?: string;
  remote?: string | boolean;
  branch?: string;
  [key: string]: unknown;
};
export function runTransfer(operation: 'clone', args: Args): Promise<Project>;
export function runTransfer(operation: Exclude<Operation, 'clone'>, args: Args): Promise<GitExecResult>;
export async function runTransfer(operation: Operation, args: Args): Promise<Project | GitExecResult> {
  const path = args.repoPath ?? args.targetDir;
  if (!path) throw new Error('Missing transfer path');
  if (hasActiveTransfer(path)) throw new Error(i18n.t('common:transfer.busy'));
  const { tasks } = useTransferStore.getState();
  const id = ++nextId;
  const queued = inUse >= maxConcurrent;
  const started = Date.now();
  const destination =
    typeof args.remote === 'string' && !args.remote.includes('@') && !args.remote.includes(':')
      ? [args.remote, args.branch].filter(Boolean).join('/')
      : undefined;
  const task: Transfer = {
    id,
    path,
    operation,
    destination,
    started,
    lastActivity: started,
    status: queued ? 'queued' : 'running',
    phase: 'starting',
    lines: [],
  };
  useTransferStore.setState({ tasks: [task, ...tasks.filter((t, i) => !t.finished || i < 19)] });

  if (queued) {
    const start = await new Promise<boolean>((resolve) => waiting.set(id, resolve));
    if (!start) {
      patch(id, { status: 'cancelled', finished: Date.now() });
      const message = i18n.t('common:transfer.cancelled');
      if (operation === 'clone') throw new CloneCancelled(message);
      return { success: false, code: -2, stdout: '', stderr: message, transferNotice: message };
    }
  } else {
    inUse++;
  }
  try {
    const progress = new Channel<string>();
    progress.onmessage = (line) => receive(id, line);
    patch(id, { status: 'running', channelId: progress.id, lastActivity: Date.now() });
    const command = args.cardSync ? 'git_card_sync' : 'git_' + operation;
    const result = await invoke<Project | (GitExecResult & { target?: Target })>(command, {
      ...args,
      progress,
    });
    if (!('success' in result) || result.success) {
      patch(id, { status: 'done', finished: Date.now() });
      return result;
    }
    const cancelled = result.code === -2;
    const interrupted =
      cancelled ||
      /timed out|disconnect|unexpected hang|hung up|rpc failed|reset by peer|broken pipe|early eof|empty reply|connection (?:closed|lost)/i.test(
        result.stderr
      );
    if (operation === 'push' && interrupted && !/\[rejected\]|\[remote rejected\]/i.test(result.stderr)) {
      const status = result.target ? await verify(id, path, result.target, 10) : 'unknown';
      if (!result.target) patch(id, { status, finished: Date.now() });
      const transferNotice = i18n.t(`common:transfer.${status}` as const);
      return { ...result, success: status === 'verified', transferNotice, stderr: transferNotice };
    }
    patch(id, { status: cancelled ? 'cancelled' : 'failed', finished: Date.now() });
    const message = i18n.t('common:transfer.cancelled');
    return cancelled ? { ...result, transferNotice: message, stderr: message } : result;
  } catch (error) {
    const cancelled = String(error) === 'clone_cancelled';
    patch(id, { status: cancelled ? 'cancelled' : 'failed', finished: Date.now() });
    if (cancelled) throw new CloneCancelled(i18n.t('common:transfer.cancelled'));
    throw error;
  } finally {
    releaseSlot();
  }
}
