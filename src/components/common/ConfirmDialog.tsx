import { useEffect, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';
import { useConfirmStore } from '../../stores/useConfirmStore';

export function ConfirmDialog() {
  const { t } = useTranslation('common');
  const { pending, closeConfirm } = useConfirmStore();
  const [checked, setChecked] = useState(false);
  const [typed, setTyped] = useState('');

  useLayoutEffect(() => {
    setChecked(false);
    setTyped('');
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [pending, closeConfirm]);

  if (!pending) return null;

  const isChecked = checked && Boolean(pending.checkboxLabel) && !pending.checkboxDisabled;
  const isDanger = Boolean(pending.danger || (isChecked && pending.checkedConfirmText));

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        e.stopPropagation();
        closeConfirm(false);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800">
          <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            {isDanger ? (
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            ) : (
              <HelpCircle className="w-4 h-4 text-teal-600 shrink-0" />
            )}
            <span>{pending.title || t('actions.confirm')}</span>
          </h3>
          <button
            type="button"
            onClick={() => closeConfirm(false)}
            aria-label={t('actions.close')}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto px-5 py-4 text-xs text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] select-text">
          {pending.message}
          {pending.requireText && (
            <label className="mt-3 block">
              <span className="mb-1 block font-medium text-gray-900 dark:text-gray-100">
                {pending.requireText}
              </span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                autoFocus
              />
            </label>
          )}
          {pending.checkboxLabel && (
            <label className={`mt-3 flex items-start gap-2 select-none ${pending.checkboxDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                disabled={pending.checkboxDisabled}
                checked={isChecked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 w-3.5 h-3.5 rounded border-gray-300 text-rose-600 focus:ring-rose-500"
              />
              <span className="min-w-0">
                <span className="block font-medium text-gray-900 dark:text-gray-100">
                  {pending.checkboxLabel}
                </span>
                {pending.checkboxHint && (
                  <span className="block mt-0.5 text-[11px] text-gray-500 dark:text-gray-400 [overflow-wrap:anywhere]">
                    {pending.checkboxHint}
                  </span>
                )}
              </span>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 bg-gray-50/70 dark:bg-gray-950/40 border-t border-gray-100 dark:border-gray-800 text-xs">
          <button
            type="button"
            onClick={() => closeConfirm(false)}
            className="px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-medium transition-colors"
          >
            {pending.cancelText || t('actions.cancel')}
          </button>
          {pending.alternativeText && (
            <button
              type="button"
              onClick={() => closeConfirm('alternative')}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 hover:border-teal-500 font-medium"
            >
              {pending.alternativeText}
            </button>
          )}
          <button
            type="button"
            onClick={() => closeConfirm(true, isChecked)}
            disabled={Boolean(pending.requireText) && typed !== pending.requireText}
            className={`px-4 py-1.5 rounded-lg text-white font-semibold transition-colors disabled:opacity-40 ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-teal-600 hover:bg-teal-700'
            }`}
          >
            {isChecked && pending.checkedConfirmText ? pending.checkedConfirmText : pending.confirmText || t('actions.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
