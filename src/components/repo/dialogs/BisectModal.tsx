import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { SearchCode, X, Play } from 'lucide-react';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useEscapeKey } from '../../../hooks/useEscapeKey';

export function BisectModal() {
  const { t } = useTranslation(['repo', 'common']);
  const {
    activeModal,
    setActiveModal,
    bisectPresetBad,
    branches,
    tags,
    graphNodes,
    startBisect,
  } = useRepoStore(
    useShallow((s) => ({
      activeModal: s.activeModal,
      setActiveModal: s.setActiveModal,
      bisectPresetBad: s.bisectPresetBad,
      branches: s.branches,
      tags: s.tags,
      graphNodes: s.graphNodes,
      startBisect: s.startBisect,
    }))
  );

  const isOpen = activeModal === 'bisect';
  useEscapeKey(isOpen, () => setActiveModal(null));

  const refSuggestions = useMemo(() => {
    const items: string[] = ['HEAD'];
    for (const tItem of tags) {
      if (!items.includes(tItem.name)) items.push(tItem.name);
    }
    for (const b of branches) {
      if (!items.includes(b.name)) items.push(b.name);
    }
    for (const node of graphNodes.slice(0, 20)) {
      if (!items.includes(node.commit.shortId)) items.push(node.commit.shortId);
    }
    return items;
  }, [tags, branches, graphNodes]);

  const defaultGood = useMemo(() => {
    if (tags.length > 0) return tags[0].name;
    if (graphNodes.length >= 10) return graphNodes[9].commit.shortId;
    if (graphNodes.length > 1) return graphNodes[graphNodes.length - 1].commit.shortId;
    return '';
  }, [tags, graphNodes]);

  const [badRef, setBadRef] = useState('HEAD');
  const [goodRef, setGoodRef] = useState(defaultGood);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setBadRef(bisectPresetBad || 'HEAD');
    setGoodRef(defaultGood);
  }, [isOpen, bisectPresetBad, defaultGood]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!badRef.trim() || !goodRef.trim() || submitting) return;
    setSubmitting(true);
    try {
      const ok = await startBisect(badRef.trim(), goodRef.trim());
      if (ok) {
        setActiveModal(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <SearchCode className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {t('repo:dialogs.bisect.title')}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {t('repo:dialogs.bisect.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <datalist id="bisect-ref-list">
            {refSuggestions.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
              {t('repo:dialogs.bisect.badLabel')}
            </label>
            <input
              type="text"
              list="bisect-ref-list"
              value={badRef}
              onChange={(e) => setBadRef(e.target.value)}
              placeholder={t('repo:dialogs.bisect.badPlaceholder')}
              className="w-full h-9 px-3 text-xs font-mono bg-white dark:bg-gray-950 border border-gray-300 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
              {t('repo:dialogs.bisect.goodLabel')}
            </label>
            <input
              type="text"
              list="bisect-ref-list"
              value={goodRef}
              onChange={(e) => setGoodRef(e.target.value)}
              placeholder={t('repo:dialogs.bisect.goodPlaceholder')}
              className="w-full h-9 px-3 text-xs font-mono bg-white dark:bg-gray-950 border border-gray-300 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              {t('common:actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={!badRef.trim() || !goodRef.trim() || submitting}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? t('repo:dialogs.bisect.starting')
                  : t('repo:dialogs.bisect.startBtn')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
