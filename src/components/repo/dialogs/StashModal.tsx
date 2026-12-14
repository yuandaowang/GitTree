import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import { useRepoStore } from '../../../stores/useRepoStore';
import { confirmDialog } from '../../../stores/useConfirmStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { tauriApi } from '../../../lib/tauri';
import { DiffViewer } from '../DiffViewer';
import type { StashDiff, StashInfo } from '../../../types';
import { Archive, X, Plus, Trash2, ArrowUpRight, CopyCheck } from 'lucide-react';

export function StashModal() {
  const { t } = useTranslation('repo');
  const {
    activeModal,
    setActiveModal,
    stashes,
    applyStash,
    popStash,
    dropStash,
    executingCmd,
    currentRepoPath,
    loadRepoData,
    stashPresetIndex,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      stashes: s.stashes,
      applyStash: s.applyStash,
      popStash: s.popStash,
      dropStash: s.dropStash,
      executingCmd: s.executingCmd,
      currentRepoPath: s.currentRepoPath,
      loadRepoData: s.loadRepoData,
      stashPresetIndex: s.stashPresetIndex,
    }))
  );

  const [stashMsg, setStashMsg] = useState('');
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [selection, setSelection] = useState<StashInfo | null>(null);
  const [stashDiff, setStashDiff] = useState<StashDiff | null>(null);
  const [previewPart, setPreviewPart] = useState<'tracked' | 'untracked' | null>(null);
  const [allowLarge, setAllowLarge] = useState(false);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const selected = stashes.find((stash) => stash === selection || (
    stash.index === selection?.index && stash.commitId === selection.commitId
  )) ?? stashes.find((stash) => stash.commitId === selection?.commitId);
  const selectedIndex = selected?.index;

  useEscapeKey(activeModal === 'stash', () => setActiveModal(null));

  useEffect(() => {
    const preset = activeModal === 'stash'
      ? useRepoStore.getState().stashes.find((stash) => stash.index === stashPresetIndex)
      : undefined;
    selectStash(preset ?? null);
  }, [activeModal, stashPresetIndex, currentRepoPath]);

  useEffect(() => {
    if (activeModal !== 'stash' || !currentRepoPath || selectedIndex === undefined) return;
    let cancelled = false;
    setLoadingDiff(true);
    void tauriApi.getStashDiff(currentRepoPath, selectedIndex, allowLarge).then(
      (diff) => { if (!cancelled) setStashDiff(diff); },
      () => { if (!cancelled) setStashDiff(null); },
    ).finally(() => {
      if (!cancelled) setLoadingDiff(false);
    });
    return () => { cancelled = true; };
  }, [activeModal, currentRepoPath, selection, selectedIndex, allowLarge]);

  function selectStash(stash: StashInfo | null) {
    setSelection(stash);
    setStashDiff(null);
    setPreviewPart(null);
    setAllowLarge(false);
    setLoadingDiff(stash !== null);
  }

  if (activeModal !== 'stash') return null;

  const hasTrackedChanges = Boolean(stashDiff?.tracked.isBinary || stashDiff?.tracked.totalLines);
  const showUntracked = Boolean(stashDiff?.untracked && (previewPart === 'untracked' || (!previewPart && !hasTrackedChanges)));
  const preview = showUntracked ? stashDiff?.untracked : stashDiff?.tracked;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentRepoPath) return;
    const previousStash = stashes[0]?.commitId;
    setIsSaving(true);
    try {
      const res = await tauriApi.gitStash(
        currentRepoPath,
        stashMsg.trim() || undefined,
        includeUntracked
      );
      useRepoStore.setState({
        lastCmdResult: {
          ...res,
          commandLabel: 'git stash push',
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        setStashMsg('');
        toast.success(t('toast.stashSaved'));
        await loadRepoData();
        const state = useRepoStore.getState();
        const newest = state.stashes[0];
        if (state.currentRepoPath === currentRepoPath && newest && newest.commitId !== previousStash) {
          selectStash(newest);
        }
      } else {
        toast.error(t('toast.stashSaveFailed', { error: res.stderr || res.stdout }));
      }
    } catch (err: unknown) {
      toast.error(t('toast.stashSaveFailed', { error: String(err) }));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDrop = async (index: number) => {
    const ok = await confirmDialog({
      title: t('dialogs.stash.dropTooltip'),
      message: t('dialogs.stash.confirmDrop', { index }),
      danger: true,
    });
    if (ok) {
      await dropStash(index);
      if (selectedIndex === index) {
        selectStash(null);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-4xl h-[75vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <Archive className="w-4 h-4 text-blue-500" />
            <span>{t('dialogs.stash.title')}</span>
          </h2>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* Left Side: Save + Stash List */}
          <div className="w-96 border-r border-gray-100 dark:border-gray-800 p-4 flex flex-col gap-4 text-xs overflow-hidden shrink-0">
            <form
              onSubmit={handleSave}
              className="space-y-3 p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800"
            >
              <span className="font-bold text-gray-700 dark:text-gray-300 block">
                {t('dialogs.stash.saveTitle')}
              </span>
              <input
                type="text"
                value={stashMsg}
                onChange={(e) => setStashMsg(e.target.value)}
                placeholder={t('dialogs.stash.messagePlaceholder')}
                className="w-full h-8 px-3 text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-blue-500"
              />
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer" title={t('dialogs.stash.includeUntrackedHint')}>
                  <input
                    type="checkbox"
                    checked={includeUntracked}
                    onChange={(e) => setIncludeUntracked(e.target.checked)}
                    className="rounded border-gray-300 text-teal-600"
                  />
                  <span className="text-gray-600 dark:text-gray-400">
                    {t('dialogs.stash.includeUntracked')}
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isSaving || executingCmd}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('dialogs.stash.saveButton')}</span>
                </button>
              </div>
            </form>

            <div className="flex-1 flex flex-col min-h-0 space-y-2">
              <span className="font-bold text-gray-700 dark:text-gray-300 block">
                {t('dialogs.stash.listTitle', { count: stashes.length })}
              </span>
              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {stashes.length === 0 ? (
                  <div className="py-8 text-center text-gray-400">{t('dialogs.stash.empty')}</div>
                ) : (
                  stashes.map((s) => (
                    <div
                      key={s.index}
                      onClick={() => { if (s.index !== selectedIndex) selectStash(s); }}
                      className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-colors space-y-2 ${
                        selectedIndex === s.index
                          ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800'
                          : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-800 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <Archive className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <span className="font-bold font-mono block">stash@{`{${s.index}}`}</span>
                          <span className="text-gray-500 truncate block text-[11px]">
                            {s.message}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-end gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => void applyStash(s.index)}
                          className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 hover:bg-blue-600 hover:text-white font-medium flex items-center gap-1 transition-colors"
                          title={t('dialogs.stash.applyTooltip')}
                        >
                          <CopyCheck className="w-3 h-3" />
                          <span>{t('dialogs.stash.apply')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void popStash(s.index)}
                          className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 hover:bg-teal-600 hover:text-white font-medium flex items-center gap-1 transition-colors"
                          title={t('dialogs.stash.popTooltip')}
                        >
                          <ArrowUpRight className="w-3 h-3" />
                          <span>{t('dialogs.stash.pop')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDrop(s.index)}
                          className="p-1 hover:text-rose-600 text-gray-400"
                          title={t('dialogs.stash.dropTooltip')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right Side: Stash Diff Preview */}
          <div className="flex min-w-0 flex-1 flex-col">
            {selectedIndex !== undefined && stashDiff?.untracked && hasTrackedChanges && (
              <div className="flex shrink-0 gap-1 border-b border-gray-200 px-3 py-2 text-xs dark:border-gray-800">
                {(['tracked', 'untracked'] as const).map((part) => {
                  const active = showUntracked === (part === 'untracked');
                  return (
                    <button
                      type="button"
                      key={part}
                      aria-pressed={active}
                      onClick={() => setPreviewPart(part)}
                      className={`rounded px-2.5 py-1 ${active ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'}`}
                    >
                      {t(`dialogs.stash.${part}`)}
                    </button>
                  );
                })}
              </div>
            )}
            <DiffViewer
              diffOverride={selectedIndex === undefined ? null : (preview ?? null)}
              filePathOverride={selectedIndex === undefined ? null : `stash@{${selectedIndex}}`}
              badgeOverride={t(showUntracked ? 'dialogs.stash.untracked' : 'dialogs.stash.patchBadge')}
              loadingOverride={selectedIndex !== undefined && loadingDiff}
              onLoadFull={() => setAllowLarge(true)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
