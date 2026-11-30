import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  delayMs?: number;
  placement?: 'top' | 'bottom';
  className?: string;
}

interface TooltipCoords {
  x: number;
  y: number;
  effectivePlacement: 'top' | 'bottom';
  adjusted: boolean;
}

// Allows instant 0ms switching when gliding across adjacent tooltips (e.g. card status icons).
let lastTooltipClosedAt = 0;
const WARM_GLIDE_WINDOW_MS = 250;

export function Tooltip({
  content,
  children,
  delayMs = 100,
  placement = 'top',
  className = '',
}: TooltipProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const computeAndShow = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const flipToBottom = placement === 'top' && rect.top < 44;
    const flipToTop = placement === 'bottom' && window.innerHeight - rect.bottom < 44;
    const effectivePlacement: 'top' | 'bottom' = flipToBottom
      ? 'bottom'
      : flipToTop
      ? 'top'
      : placement;

    const x = rect.left + rect.width / 2;
    const y = effectivePlacement === 'top' ? rect.top - 7 : rect.bottom + 7;
    setCoords({ x, y, effectivePlacement, adjusted: false });
  };

  const scheduleShow = () => {
    if (!content) return;
    clearTimer();
    const isWarmGlide = Date.now() - lastTooltipClosedAt < WARM_GLIDE_WINDOW_MS;
    if (delayMs <= 0 || isWarmGlide) {
      computeAndShow();
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      computeAndShow();
    }, delayMs);
  };

  const hide = () => {
    clearTimer();
    setCoords((prev) => {
      if (prev !== null) {
        lastTooltipClosedAt = Date.now();
      }
      return null;
    });
  };

  useEffect(() => {
    return () => clearTimer();
  }, []);

  useLayoutEffect(() => {
    if (!coords || coords.adjusted || !tooltipRef.current) return;
    const tipRect = tooltipRef.current.getBoundingClientRect();
    let dx = 0;
    if (tipRect.left < 8) {
      dx = 8 - tipRect.left;
    } else if (tipRect.right > window.innerWidth - 8) {
      dx = window.innerWidth - 8 - tipRect.right;
    }
    if (dx !== 0) {
      setCoords((prev) => (prev ? { ...prev, x: prev.x + dx, adjusted: true } : null));
    }
  }, [coords]);

  useEffect(() => {
    if (!coords) return;
    const handleScrollOrResize = () => hide();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [coords]);

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={scheduleShow}
        onMouseLeave={hide}
        onPointerDown={hide}
        onFocus={scheduleShow}
        onBlur={hide}
        className={`inline-flex items-center min-w-0 ${className}`}
      >
        {children}
      </span>

      {coords &&
        content &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{
              left: coords.x,
              top: coords.y,
            }}
            className={`fixed z-[70] pointer-events-none -translate-x-1/2 ${
              coords.effectivePlacement === 'top' ? '-translate-y-full' : ''
            } px-2.5 py-1 rounded-md bg-gray-900 dark:bg-gray-800 text-white border border-gray-800 dark:border-gray-700 text-[11px] font-medium shadow-lg whitespace-nowrap`}
          >
            {content}
          </div>,
          document.body
        )}
    </>
  );
}
