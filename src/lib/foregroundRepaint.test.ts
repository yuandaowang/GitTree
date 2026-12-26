import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelForegroundRepaint,
  onForegroundRestore,
  scheduleForegroundRepaint,
} from './foregroundRepaint';

describe('foregroundRepaint', () => {
  let frames: Array<{ id: number; cb: FrameRequestCallback }> = [];
  let nextFrameId = 1;

  beforeEach(() => {
    frames = [];
    nextFrameId = 1;
    document.body.innerHTML = '';
    document.documentElement.style.opacity = '';
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextFrameId++;
      frames.push({ id, cb });
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames = frames.filter((item) => item.id !== id);
    });
  });

  afterEach(() => {
    cancelForegroundRepaint();
    vi.restoreAllMocks();
  });

  const flushNextFrame = () => {
    const next = frames.shift();
    if (next) next.cb(performance.now());
  };

  it('nudges and restores opacity on visible surfaces and notifies listeners once per cycle', () => {
    const visible = document.createElement('div');
    visible.dataset.repaintSurface = 'true';
    visible.getClientRects = () => [new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList;

    const hidden = document.createElement('div');
    hidden.dataset.repaintSurface = 'true';
    hidden.getClientRects = () => [] as unknown as DOMRectList;

    document.body.append(visible, hidden);

    const listener = vi.fn();
    const unsubscribe = onForegroundRestore(listener);

    scheduleForegroundRepaint();
    scheduleForegroundRepaint();
    expect(frames).toHaveLength(1);

    flushNextFrame();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.opacity).toBe('0.999');
    expect(visible.style.opacity).toBe('0.999');
    expect(hidden.style.opacity).toBe('');
    expect(frames).toHaveLength(1);

    flushNextFrame();
    expect(document.documentElement.style.opacity).toBe('');
    expect(visible.style.opacity).toBe('');

    unsubscribe();
    scheduleForegroundRepaint();
    flushNextFrame();
    flushNextFrame();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('cleans up pending opacity and animation frames on cancel', () => {
    scheduleForegroundRepaint();
    flushNextFrame();
    expect(document.documentElement.style.opacity).toBe('0.999');
    expect(frames).toHaveLength(1);

    cancelForegroundRepaint();
    expect(document.documentElement.style.opacity).toBe('');
    expect(frames).toHaveLength(0);
  });

  it('skips repaint if the document became hidden before the animation frame ran', () => {
    const listener = vi.fn();
    const unsubscribe = onForegroundRestore(listener);

    scheduleForegroundRepaint();
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    flushNextFrame();

    expect(listener).not.toHaveBeenCalled();
    expect(document.documentElement.style.opacity).toBe('');
    expect(frames).toHaveLength(0);
    unsubscribe();
  });
});
