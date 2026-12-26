import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, CircleStop, Copy, MoreHorizontal, ShieldCheck, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { copyText } from '../../lib/clipboard';
import { useHygieneStore } from '../../stores/useHygieneStore';
import type { IntegrityReport, RepoHygieneReport } from '../../types';

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export function IntegrityAction({ report, primary, disabled }: {
  report: RepoHygieneReport;
  primary: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation('dashboard');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const check = () => {
    setOpen(false);
    void useHygieneStore.getState().run(report, { kind: 'integrity' });
  };
  const label = t('hygiene.integrity.check');
  if (primary) return (
    <button type="button" disabled={disabled} onClick={check}
      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium px-2.5 py-1.5 disabled:opacity-50">
      <ShieldCheck size={14} />{label}
    </button>
  );

  return (
    <div className="relative" onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    }} onKeyDown={(e) => {
      if (e.key === 'Escape' && open) {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      <button type="button" ref={trigger} aria-expanded={open} disabled={disabled}
        title={t('card.moreActionsTooltip')} aria-label={t('card.moreActionsTooltip')}
        className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50"
        onClick={() => setOpen(!open)}><MoreHorizontal size={16} /></button>
      {open && <button type="button" disabled={disabled} onClick={check}
        className="absolute z-10 top-full right-0 flex items-center gap-2 whitespace-nowrap rounded-lg border border-gray-200 bg-white p-2.5 text-xs font-medium shadow-lg hover:text-teal-700 dark:bg-gray-800 dark:border-gray-700 dark:hover:text-teal-300">
        <ShieldCheck size={14} />{label}
      </button>}
    </div>
  );
}

export function IntegrityProgress({ id }: { id: string }) {
  const { t } = useTranslation(['dashboard', 'common']);
  const task = useHygieneStore((s) => s.checks[id]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!task) return null;
  const phase = t(`dashboard:hygiene.integrity.phase.${task.phase}`);
  return (
    <div className="mx-3.5 mb-3 space-y-1.5 text-xs">
      <div className="flex items-center gap-2">
        <span>{phase}</span>
        {task.percent !== undefined && <span className="tabular-nums">{task.percent}%</span>}
        <span className="tabular-nums text-gray-500 dark:text-gray-400">{elapsed(now - task.started)}</span>
        <button type="button" className="ml-auto text-rose-700 dark:text-rose-300 disabled:opacity-50"
          disabled={task.cancelling} onClick={() => void useHygieneStore.getState().cancelCheck(id)}>
          {task.cancelling ? t('dashboard:hygiene.integrity.cancelling') : t('common:actions.cancel')}
        </button>
      </div>
      <progress value={task.percent} max={100} aria-label={phase} className="w-full h-1.5 accent-teal-600" />
    </div>
  );
}

export function IntegrityResult({ report, project, onDismiss }: {
  report: IntegrityReport;
  project: string;
  onDismiss: () => void;
}) {
  const { t } = useTranslation(['dashboard', 'common']);
  const title = t(`dashboard:hygiene.integrity.status.${report.status}`);
  const cancelled = report.status === 'cancelled';
  const healthy = report.status === 'clean';
  const titleClass = cancelled ? 'bg-gray-100 dark:bg-gray-800'
    : healthy ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
    : 'bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200';
  const Icon = cancelled ? CircleStop : healthy ? CheckCircle2 : AlertTriangle;
  const packs = report.packsWithoutIndex;
  const findings: string[] = [];
  if (report.missingCommits) findings.push(t('dashboard:hygiene.integrity.commits', { count: report.missingCommits }));
  if (report.missingOther) findings.push(t('dashboard:hygiene.integrity.objects', { count: report.missingOther }));
  if (report.referenceErrors) findings.push(t('dashboard:hygiene.integrity.references'));
  if (packs.length) findings.push(t('dashboard:hygiene.integrity.packs', { count: packs.length }));
  const notes = [
    report.partialClone && t('dashboard:hygiene.integrity.partial'),
    packs.length > 0 && t('dashboard:hygiene.integrity.packsNote'),
    report.truncated && t('dashboard:hygiene.integrity.truncated'),
  ].filter(Boolean).join(' ');
  const details = [
    'git fsck --full --no-dangling --no-lost-found --progress',
    t('dashboard:hygiene.integrity.exit', { code: report.exitCode }),
    ...report.diagnostics, ...packs,
  ].join('\n');
  const copy = async () => {
    try {
      await copyText([`${project} · ${title} · ${elapsed(report.elapsedMs)}`, ...findings, notes, details].join('\n'));
      toast.success(t('common:actions.copied'));
    } catch {
      toast.error(t('common:actions.copyFailed'));
    }
  };
  return (
    <section role={healthy || cancelled ? 'status' : 'alert'}
      className={`mx-3.5 mb-3 rounded-lg p-3 text-xs space-y-2 select-text ${titleClass}`}>
      <div className="flex items-center gap-2">
        <Icon size={15} /><strong>{title}</strong>
        <span className="font-mono text-[11px]">{elapsed(report.elapsedMs)}</span>
        <button type="button" className="ml-auto p-0.5" aria-label={t('common:actions.dismiss')} onClick={onDismiss}>
          <X size={14} />
        </button>
      </div>
      {!cancelled && <>
        {findings.length > 0 && <p className="font-medium">{findings.join(' · ')}</p>}
        {notes && <p className="leading-relaxed">{notes}</p>}
        <div className="flex items-start gap-3">
          <details className="flex-1 min-w-0">
            <summary className="cursor-pointer">{t('dashboard:hygiene.integrity.details')}</summary>
            <pre className="mt-2 max-h-44 overflow-auto rounded-lg p-2.5 bg-gray-950 text-gray-200 text-[11px] whitespace-pre-wrap break-all">{details}</pre>
          </details>
          <button type="button" className="flex items-center gap-1 hover:underline shrink-0" onClick={() => void copy()}>
            <Copy size={13} />{t('dashboard:hygiene.integrity.copy')}
          </button>
        </div>
      </>}
    </section>
  );
}
