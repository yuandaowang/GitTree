/**
 * Lightweight FLIP (First-Last-Invert-Play) layout animation and zero-rerender
 * floating drag preview tracker for dashboard ProjectCard reordering.
 */

const pendingRects = new Map<string, DOMRect>();
const activeCleanups = new WeakMap<HTMLElement, () => void>();

let activeFloatingEl: HTMLElement | null = null;
let floatingOffsetX = 0;
let floatingOffsetY = 0;

/** Snapshot current viewport rects of all non-clone project cards before an in-memory reorder. */
export function snapshotCardRects(container: HTMLElement | null): void {
  pendingRects.clear();
  if (!container) return;
  const cards = container.querySelectorAll<HTMLElement>(
    '[data-project-id]:not([data-floating-clone="true"])'
  );
  for (const el of cards) {
    const id = el.getAttribute('data-project-id');
    if (id) {
      pendingRects.set(id, el.getBoundingClientRect());
    }
  }
}

/** Invert & play smooth CSS transforms for every card whose grid/list slot changed. */
export function playCardFlipAnimation(container: HTMLElement | null): void {
  if (!container || pendingRects.size === 0) return;
  const prevMap = new Map(pendingRects);
  pendingRects.clear();

  const moved: Array<{ el: HTMLElement; dx: number; dy: number }> = [];
  const cards = container.querySelectorAll<HTMLElement>(
    '[data-project-id]:not([data-floating-clone="true"])'
  );

  for (const el of cards) {
    const id = el.getAttribute('data-project-id');
    if (!id) continue;
    const prev = prevMap.get(id);
    if (!prev) continue;
    const next = el.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      moved.push({ el, dx, dy });
    }
  }

  if (moved.length === 0) return;

  // Cancel any stale transition cleanup and jump elements to their prior position
  for (const { el, dx, dy } of moved) {
    activeCleanups.get(el)?.();
    el.style.willChange = 'transform';
    el.style.transition = 'none';
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }

  // Single batched reflow before triggering the animated return to natural layout
  void container.offsetHeight;

  window.requestAnimationFrame(() => {
    for (const { el } of moved) {
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';

      const clearInlineStyles = () => {
        el.style.transition = '';
        el.style.transform = '';
        el.style.willChange = '';
        window.clearTimeout(fallbackTimer);
        el.removeEventListener('transitionend', handleEnd);
        activeCleanups.delete(el);
      };

      const handleEnd = (ev: TransitionEvent) => {
        if (ev.target === el && ev.propertyName === 'transform') {
          clearInlineStyles();
        }
      };

      const fallbackTimer = window.setTimeout(clearInlineStyles, 260);
      el.addEventListener('transitionend', handleEnd);
      activeCleanups.set(el, clearInlineStyles);
    }
  });
}

export function registerFloatingDragEl(
  el: HTMLElement | null,
  offsetX: number,
  offsetY: number
): void {
  activeFloatingEl = el;
  floatingOffsetX = offsetX;
  floatingOffsetY = offsetY;
}

export function updateFloatingDragPosition(clientX: number, clientY: number): void {
  if (!activeFloatingEl) return;
  activeFloatingEl.style.transform = `translate3d(${clientX - floatingOffsetX}px, ${clientY - floatingOffsetY}px, 0)`;
}
