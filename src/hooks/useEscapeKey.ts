import { useEffect } from 'react';
import { useConfirmStore } from '../stores/useConfirmStore';

/**
 * Registers an Escape-key listener when `enabled` is true.
 * Skips IME composition and defers to any active ConfirmDialog.
 */
export function useEscapeKey(enabled: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (useConfirmStore.getState().pending) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      onEscape();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, onEscape]);
}
