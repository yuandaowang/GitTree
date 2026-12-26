import { create } from 'zustand';
import { Channel } from '@tauri-apps/api/core';
import { tauriApi } from '../lib/tauri';
import type { HygieneAction, HygieneOutcome, IntegrityReport, RepoHygieneReport, WorkspaceHygieneSummary } from '../types';
import { useWorkspaceStore } from './useWorkspaceStore';

type Task = HygieneAction | { kind: 'integrity' };
type Kind = Task['kind'];

interface CheckProgress {
  channelId: number;
  started: number;
  phase: 'starting' | 'directories' | 'objects' | 'connectivity' | 'graph' | 'packs';
  percent?: number;
  cancelling: boolean;
}

function parseProgress(line: string): Pick<CheckProgress, 'phase' | 'percent'> {
  const phase = /commit[ -]graph/i.test(line) ? 'graph'
    : /multi[ -]pack|pack[ -]index/i.test(line) ? 'packs'
    : /object directories/i.test(line) ? 'directories'
    : /connectivity/i.test(line) ? 'connectivity' : 'objects';
  const percent = /\b(\d{1,3})%/.exec(line);
  return { phase, percent: percent ? Number(percent[1]) : undefined };
}

export interface HygieneResult extends Omit<HygieneOutcome, 'report'> {
  kind: Kind;
  beforeBytes: number;
  afterBytes: number | null;
  integrity?: IntegrityReport;
}

export function needsAttention(report: RepoHygieneReport) {
  return !!(report.error || report.identityMismatch || report.largeGitDir || report.branches.length);
}

export function summarize(reports: RepoHygieneReport[]) {
  return {
    scannedRepos: reports.filter((r) => !r.pathIssue).length,
    totalGitDirBytes: reports.reduce((sum, report) => sum + report.gitDirSizeBytes, 0),
    identityMismatchCount: reports.filter((r) => r.identityMismatch).length,
    largeRepoCount: reports.filter((r) => r.largeGitDir).length,
    staleBranchRepoCount: reports.filter((r) => r.branches.some((b) => b.state === 'merged')).length,
  };
}

export function failed(result: HygieneResult) {
  return !!result.error || result.failures.length > 0 ||
    !!(result.integrity && !['clean', 'cancelled'].includes(result.integrity.status));
}

interface HygieneState {
  scan: WorkspaceHygieneSummary | null;
  baseline: ReturnType<typeof summarize> | null;
  loading: boolean;
  scanError: string | null;
  pending: Record<string, Kind>;
  checks: Record<string, CheckProgress>;
  cancelCheck: (id: string) => Promise<void>;
  results: Record<string, HygieneResult[]>;
  rescan: () => Promise<void>;
  run: (report: RepoHygieneReport, action: Task) => Promise<void>;
  dismiss: (id: string, kind: Kind) => void;
}

// Keep active operations and failures across modal close/reopen, never on disk.
export const useHygieneStore = create<HygieneState>((set, get) => ({
  scan: null,
  baseline: null,
  loading: false,
  scanError: null,
  pending: {},
  checks: {},
  results: {},

  rescan: async () => {
    if (get().loading || Object.keys(get().pending).length) return;
    set({ loading: true, scanError: null });
    try {
      const scan = await tauriApi.scanWorkspaceHygiene();
      set((state) => {
        const previous = new Map(state.scan?.reports.map((r) => [r.projectId, r.localPath]));
        const results: HygieneState['results'] = {};
        for (const { projectId, localPath } of scan.reports) {
          if (previous.get(projectId) !== localPath) continue;
          const errors = state.results[projectId]?.filter(failed);
          if (errors?.length) results[projectId] = errors;
        }
        return { scan, baseline: summarize(scan.reports), results, loading: false };
      });
    } catch (error) {
      set({ scanError: String(error), loading: false });
    }
  },

  cancelCheck: async (id) => {
    const task = get().checks[id];
    if (!task || task.cancelling) return;
    set((s) => ({ checks: { ...s.checks, [id]: { ...task, cancelling: true } } }));
    const accepted = await tauriApi.cancelIntegrity(task.channelId).catch(() => false);
    if (!accepted && get().checks[id]?.channelId === task.channelId) {
      set((s) => ({ checks: { ...s.checks, [id]: { ...s.checks[id], cancelling: false } } }));
    }
  },

  run: async (report, action) => {
    const { projectId: id, localPath } = report;
    const { scan, pending, loading, scanError } = get();
    if (!scan?.reports.includes(report) || !report.trusted || pending[id] || loading || scanError) return;
    if (report.error && action.kind !== 'integrity') return;
    set({ pending: { ...pending, [id]: action.kind } });
    let result: HygieneOutcome;
    let integrity: IntegrityReport | undefined;
    try {
      if (action.kind === 'integrity') {
        const channel = new Channel<string>();
        const task: CheckProgress = { channelId: channel.id, started: Date.now(), phase: 'starting', cancelling: false };
        set((s) => ({ checks: { ...s.checks, [id]: task } }));
        channel.onmessage = (line) => {
          const active = get().checks[id];
          if (!active || active.channelId !== channel.id || active.cancelling) return;
          set((s) => ({ checks: { ...s.checks, [id]: { ...active, ...parseProgress(line) } } }));
        };
        integrity = await tauriApi.checkIntegrity(id, localPath, channel);
        result = { report, error: null, deleted: [], failures: [] };
      } else {
        result = await tauriApi.runHygieneAction(id, localPath, action);
      }
    } catch (error) {
      result = { report, error: String(error), deleted: [], failures: [] };
    }
    const { report: updated, ...outcome } = result;
    const entry: HygieneResult = {
      kind: action.kind, ...outcome, integrity, beforeBytes: report.gitDirSizeBytes,
      afterBytes: updated && !updated.error ? updated.gitDirSizeBytes : null,
    };
    // Apply to the latest scan, not the one captured before another repo finished.
    set((state) => {
      const remaining = { ...state.pending };
      const checks = { ...state.checks };
      delete remaining[id];
      delete checks[id];
      const current = state.scan!;
      // The checkout may have become a plain folder while maintenance ran.
      if (!updated) {
        const results = { ...state.results };
        delete results[id];
        return {
          pending: remaining, checks, results,
          scan: {
            ...current,
            reports: current.reports.filter((r) => r !== report),
            skippedFolders: current.skippedFolders + 1,
          },
        };
      }
      return {
        pending: remaining,
        checks,
        scan: { ...current, reports: current.reports.map((r) => r === report ? updated : r) },
        results: {
          ...state.results,
          [id]: [entry, ...(state.results[id] ?? []).filter((prev) => prev.kind !== action.kind)],
        },
      };
    });
    if (result.deleted.length || action.kind === 'identity') {
      void useWorkspaceStore.getState().refreshSingleProject(id, true);
    }
  },

  dismiss: (id, kind) => set((state) => ({
    results: { ...state.results, [id]: state.results[id]?.filter((r) => r.kind !== kind) ?? [] },
  })),
}));
