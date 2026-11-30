import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  SearchCode,
  CheckCircle2,
  XCircle,
  SkipForward,
  RotateCcw,
  Code2,
  Terminal,
  GitCommit,
  Sparkles,
} from 'lucide-react';
import { useRepoStore } from '../../stores/useRepoStore';
import { tauriApi } from '../../lib/tauri';

export function BisectWizardBar() {
  const { t } = useTranslation('repo');
  const {
    currentRepoPath,
    bisectState,
    stepBisect,
    resetBisect,
    setViewMode,
    setSelectedCommitId,
  } = useRepoStore(
    useShallow((s) => ({
      currentRepoPath: s.currentRepoPath,
      bisectState: s.bisectState,
      stepBisect: s.stepBisect,
      resetBisect: s.resetBisect,
      setViewMode: s.setViewMode,
      setSelectedCommitId: s.setSelectedCommitId,
    }))
  );

  const [busy, setBusy] = useState(false);

  if (!bisectState?.active) return null;

  const culprit = bisectState.culpritCommit;

  const handleStep = async (verdict: 'good' | 'bad' | 'skip') => {
    if (busy) return;
    setBusy(true);
    try {
      await stepBisect(verdict);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await resetBisect();
    } finally {
      setBusy(false);
    }
  };

  const handleJumpCulprit = () => {
    if (!culprit) return;
    setViewMode('history');
    void setSelectedCommitId(culprit.id);
  };

  return (
    <div
      className={`px-4 py-2 border-b flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 ${
        culprit
          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
          : 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {culprit ? (
          <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        ) : (
          <SearchCode className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        )}

        <div className="min-w-0">
          {culprit ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-emerald-900 dark:text-emerald-200">
                {t('dialogs.bisect.culpritTitle')}
              </span>
              <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                {t('dialogs.bisect.culpritDesc', {
                  sha: culprit.shortId,
                  summary: culprit.summary,
                  author: culprit.authorName,
                })}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-amber-900 dark:text-amber-200">
                {t('dialogs.bisect.bannerTitle')}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[10px] font-mono font-semibold">
                {t('dialogs.bisect.progressBadge', {
                  steps: bisectState.estimatedSteps,
                  remaining: bisectState.remainingCommits,
                })}
              </span>
              {bisectState.currentShortId && (
                <span className="text-amber-800 dark:text-amber-300 truncate max-w-md">
                  {t('dialogs.bisect.testingCommit', {
                    sha: bisectState.currentShortId,
                    summary: bisectState.currentSummary ?? '',
                  })}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {culprit ? (
          <button
            type="button"
            onClick={handleJumpCulprit}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
          >
            <GitCommit className="w-3.5 h-3.5" />
            <span>{t('dialogs.bisect.jumpCulprit')}</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStep('good')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('dialogs.bisect.goodBtn')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStep('bad')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-50"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>{t('dialogs.bisect.badBtn')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStep('skip')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold disabled:opacity-50"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>{t('dialogs.bisect.skipBtn')}</span>
            </button>
          </>
        )}

        {currentRepoPath && (
          <>
            <button
              type="button"
              onClick={() =>
                void tauriApi.openInEditor(currentRepoPath).catch((e) => toast.error(String(e)))
              }
              className="p-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:text-teal-600"
              title={t('toolbar.editorTooltip')}
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                void tauriApi.openInTerminal(currentRepoPath).catch((e) => toast.error(String(e)))
              }
              className="p-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:text-teal-600"
              title={t('toolbar.terminalTooltip')}
            >
              <Terminal className="w-3.5 h-3.5" />
            </button>
          </>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleReset()}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 text-[11px] font-medium disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" />
          <span>{t('dialogs.bisect.resetBtn')}</span>
        </button>
      </div>
    </div>
  );
}
