/**
 * Coordinates WebView composite repaints and virtualizer re-measurement when the
 * window returns from background / hidden state on macOS WKWebView without
 * modifying layout geometry, scroll positions, or `position: fixed` ancestors.
 */

type RestoreListener = () => void;

const restoreListeners = new Set<RestoreListener>();
let scheduledFrame: number | null = null;
let resetFrame: number | null = null;
let touchedElements: HTMLElement[] = [];

function clearTouchedOpacity() {
  for (const el of touchedElements) {
    el.style.opacity = '';
  }
  touchedElements = [];
}

export function onForegroundRestore(listener: RestoreListener): () => void {
  restoreListeners.add(listener);
  return () => {
    restoreListeners.delete(listener);
  };
}

export function cancelForegroundRepaint(): void {
  if (scheduledFrame !== null) {
    window.cancelAnimationFrame(scheduledFrame);
    scheduledFrame = null;
  }
  if (resetFrame !== null) {
    window.cancelAnimationFrame(resetFrame);
    resetFrame = null;
  }
  clearTouchedOpacity();
}

export function scheduleForegroundRepaint(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (scheduledFrame !== null || resetFrame !== null) return;

  scheduledFrame = window.requestAnimationFrame(() => {
    scheduledFrame = null;
    if (document.hidden) return;

    for (const listener of restoreListeners) {
      try {
        listener();
      } catch {
        // Keep other listeners running even if a view is tearing down.
      }
    }

    const targets: HTMLElement[] = [document.documentElement];
    const surfaces = document.querySelectorAll<HTMLElement>('[data-repaint-surface="true"]');
    for (const surface of surfaces) {
      // Skip surfaces inside hidden (`display: none`) tabs.
      if (surface.getClientRects().length > 0) {
        targets.push(surface);
      }
    }

    clearTouchedOpacity();
    for (const el of targets) {
      el.style.opacity = '0.999';
      touchedElements.push(el);
    }

    resetFrame = window.requestAnimationFrame(() => {
      resetFrame = null;
      clearTouchedOpacity();
    });
  });
}
