import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface UsePersistentSplitOptions {
  storageKey: string;
  defaultSize: number;
  minSize: number;
  maxSize: number;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function usePersistentSplit({
  storageKey,
  defaultSize,
  minSize,
  maxSize,
}: UsePersistentSplitOptions) {
  const [size, setSizeState] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          return clamp(parsed, minSize, maxSize);
        }
      }
    } catch {
      // ignore storage access issues
    }
    return clamp(defaultSize, minSize, maxSize);
  });

  const setSize = useCallback(
    (next: number | ((prev: number) => number)) => {
      setSizeState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        const clamped = clamp(Math.round(resolved), minSize, maxSize);
        try {
          localStorage.setItem(storageKey, String(clamped));
        } catch {
          // ignore storage write errors
        }
        return clamped;
      });
    },
    [storageKey, minSize, maxSize]
  );

  const reset = useCallback(() => {
    setSize(defaultSize);
  }, [defaultSize, setSize]);

  useEffect(() => {
    setSizeState((prev) => clamp(prev, minSize, maxSize));
  }, [minSize, maxSize]);

  return { size, setSize, reset };
}

interface SplitResizerProps {
  /** 'vertical' creates a left/right divider bar (col-resize); 'horizontal' creates a top/bottom bar (row-resize). */
  orientation: 'vertical' | 'horizontal';
  onDragDelta: (delta: number) => void;
  onDragEnd?: () => void;
  onReset?: () => void;
  className?: string;
}

export function SplitResizer({
  orientation,
  onDragDelta,
  onDragEnd,
  onReset,
  className = '',
}: SplitResizerProps) {
  const { t } = useTranslation('repo');
  const [dragging, setDragging] = useState(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    let lastCoord = orientation === 'vertical' ? e.clientX : e.clientY;
    setDragging(true);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const currentCoord = orientation === 'vertical' ? moveEvent.clientX : moveEvent.clientY;
      const delta = currentCoord - lastCoord;
      if (delta !== 0) {
        lastCoord = currentCoord;
        onDragDelta(delta);
      }
    };

    const handleMouseUp = () => {
      setDragging(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('mousemove', handleMouseMove, true);
      window.removeEventListener('mouseup', handleMouseUp, true);
      onDragEnd?.();
    };

    window.addEventListener('mousemove', handleMouseMove, true);
    window.addEventListener('mouseup', handleMouseUp, true);
  };

  if (orientation === 'vertical') {
    return (
      <div
        role="separator"
        aria-orientation="vertical"
        title={t('layout.resizeHint')}
        onMouseDown={handleMouseDown}
        onDoubleClick={onReset}
        className={`relative w-px shrink-0 bg-gray-200 dark:bg-gray-800 group cursor-col-resize z-10 ${className}`}
      >
        <div
          className={`absolute inset-y-0 -left-1 -right-1 transition-colors ${
            dragging ? 'bg-teal-500/40' : 'group-hover:bg-teal-500/25'
          }`}
        />
        <div
          className={`absolute inset-y-0 left-0 w-px transition-colors ${
            dragging ? 'bg-teal-500' : 'group-hover:bg-teal-500'
          }`}
        />
      </div>
    );
  }

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      title={t('layout.resizeHint')}
      onMouseDown={handleMouseDown}
      onDoubleClick={onReset}
      className={`relative h-px shrink-0 bg-gray-200 dark:bg-gray-800 group cursor-row-resize z-10 ${className}`}
    >
      <div
        className={`absolute inset-x-0 -top-1 -bottom-1 transition-colors ${
          dragging ? 'bg-teal-500/40' : 'group-hover:bg-teal-500/25'
        }`}
      />
      <div
        className={`absolute inset-x-0 top-0 h-px transition-colors ${
          dragging ? 'bg-teal-500' : 'group-hover:bg-teal-500'
        }`}
      />
    </div>
  );
}
