import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useI18n } from '../i18n';

const MIN_MAIN_STAGE_PX = 320;
const KEY_STEP_PX = 16;
const KEY_LARGE_STEP_PX = 48;

export interface UseResizableWidthOptions {
  readonly storageKey: string;
  readonly defaultWidth: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly reservedWidth?: number;
}

function computeEffectiveMax(
  minWidth: number,
  maxWidth: number,
  reservedWidth = 0,
): number {
  const safeReserved = Number.isFinite(reservedWidth)
    ? Math.max(0, reservedWidth)
    : 0;
  const viewportCap =
    typeof window !== 'undefined' && window.innerWidth > 0
      ? Math.max(minWidth, window.innerWidth - MIN_MAIN_STAGE_PX - safeReserved)
      : maxWidth;
  return Math.round(Math.max(minWidth, Math.min(maxWidth, viewportCap)));
}

function clampPanelWidth(
  value: number,
  minWidth: number,
  maxWidth: number,
  reservedWidth = 0,
): number {
  const effectiveMax = computeEffectiveMax(minWidth, maxWidth, reservedWidth);
  const clamped = Math.min(effectiveMax, Math.max(minWidth, value));
  return Math.round(clamped);
}

function readStoredWidth({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth,
  reservedWidth = 0,
}: UseResizableWidthOptions): number {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw !== null && raw.trim().length > 0) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        return clampPanelWidth(parsed, minWidth, maxWidth, reservedWidth);
      }
    }
  } catch {
    // Ignora indisponibilidade de localStorage.
  }
  return clampPanelWidth(defaultWidth, minWidth, maxWidth, reservedWidth);
}

function persistWidth(storageKey: string, width: number): void {
  try {
    window.localStorage.setItem(storageKey, String(Math.round(width)));
  } catch {
    // Ignora falha de persistência local.
  }
}

export function useResizableWidth(options: UseResizableWidthOptions) {
  const {
    storageKey,
    defaultWidth,
    minWidth,
    maxWidth,
    reservedWidth = 0,
  } = options;
  const [width, setWidthState] = useState<number>(() =>
    readStoredWidth(options),
  );
  const [effectiveMax, setEffectiveMax] = useState<number>(() =>
    computeEffectiveMax(minWidth, maxWidth, reservedWidth),
  );
  const [isResizing, setIsResizing] = useState(false);

  const setWidth = useCallback(
    (next: number) => {
      setWidthState(clampPanelWidth(next, minWidth, maxWidth, reservedWidth));
    },
    [minWidth, maxWidth, reservedWidth],
  );

  const commitWidth = useCallback(
    (next: number) => {
      const clamped = clampPanelWidth(next, minWidth, maxWidth, reservedWidth);
      setWidthState(clamped);
      persistWidth(storageKey, clamped);
    },
    [storageKey, minWidth, maxWidth, reservedWidth],
  );

  const resetWidth = useCallback(() => {
    commitWidth(defaultWidth);
  }, [commitWidth, defaultWidth]);

  useEffect(() => {
    const syncBounds = () => {
      const nextMax = computeEffectiveMax(minWidth, maxWidth, reservedWidth);
      setEffectiveMax(nextMax);
      setWidthState((curr) => Math.min(nextMax, Math.max(minWidth, curr)));
    };
    syncBounds();
    window.addEventListener('resize', syncBounds);
    return () => window.removeEventListener('resize', syncBounds);
  }, [minWidth, maxWidth, reservedWidth]);

  return {
    width,
    isResizing,
    minWidth,
    maxWidth: effectiveMax,
    setIsResizing,
    setWidth,
    commitWidth,
    resetWidth,
  };
}

interface PanelResizeHandleProps {
  readonly side: 'left' | 'right';
  readonly label: string;
  readonly width: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly isResizing: boolean;
  readonly onStartResize: () => void;
  readonly onResize: (nextWidth: number) => void;
  readonly onEndResize: (finalWidth: number) => void;
  readonly onReset: () => void;
}

interface ActiveResizeDrag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
  lastWidth: number;
  readonly prevCursor: string;
  readonly prevUserSelect: string;
  readonly removeWindowListeners: () => void;
}

export function PanelResizeHandle({
  side,
  label,
  width,
  minWidth,
  maxWidth,
  isResizing,
  onStartResize,
  onResize,
  onEndResize,
  onReset,
}: PanelResizeHandleProps) {
  const { t } = useI18n();
  const dragRef = useRef<ActiveResizeDrag | null>(null);
  const onResizeRef = useRef(onResize);
  const onEndResizeRef = useRef(onEndResize);
  const boundsRef = useRef({ minWidth, maxWidth, side });
  onResizeRef.current = onResize;
  onEndResizeRef.current = onEndResize;
  boundsRef.current = { minWidth, maxWidth, side };

  const cleanupDrag = useCallback(
    (target: HTMLElement | null, emitEnd: boolean) => {
      const drag = dragRef.current;
      if (!drag) {
        return;
      }
      dragRef.current = null;
      drag.removeWindowListeners();
      document.body.style.cursor = drag.prevCursor;
      document.body.style.userSelect = drag.prevUserSelect;
      try {
        if (target?.hasPointerCapture?.(drag.pointerId)) {
          target.releasePointerCapture(drag.pointerId);
        }
      } catch {
        // Ignora falha de liberação em ambientes sintéticos.
      }
      if (emitEnd) {
        onEndResizeRef.current(drag.lastWidth);
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      cleanupDrag(null, true);
    };
  }, [cleanupDrag]);

  const applyClientX = useCallback((clientX: number) => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const {
      minWidth: minW,
      maxWidth: maxW,
      side: activeSide,
    } = boundsRef.current;
    const dx = clientX - drag.startX;
    const delta = activeSide === 'left' ? dx : -dx;
    const nextWidth = Math.round(
      Math.min(maxW, Math.max(minW, drag.startWidth + delta)),
    );
    drag.lastWidth = nextWidth;
    onResizeRef.current(nextWidth);
  }, []);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current !== null) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget;
    const pointerId = event.pointerId;

    const handleWindowMove = (winEvent: globalThis.PointerEvent) => {
      if (dragRef.current?.pointerId === winEvent.pointerId) {
        applyClientX(winEvent.clientX);
      }
    };
    const handleWindowEnd = (winEvent: globalThis.PointerEvent) => {
      if (dragRef.current?.pointerId === winEvent.pointerId) {
        cleanupDrag(target, true);
      }
    };

    let hasCapture = false;
    try {
      if (typeof target.setPointerCapture === 'function') {
        target.setPointerCapture(pointerId);
        hasCapture = true;
      }
    } catch {
      hasCapture = false;
    }

    const handleWindowBlur = () => {
      cleanupDrag(target, true);
    };

    window.addEventListener('blur', handleWindowBlur);
    if (!hasCapture) {
      window.addEventListener('pointermove', handleWindowMove);
      window.addEventListener('pointerup', handleWindowEnd);
      window.addEventListener('pointercancel', handleWindowEnd);
    }

    const drag: ActiveResizeDrag = {
      pointerId,
      startX: event.clientX,
      startWidth: width,
      lastWidth: width,
      prevCursor: document.body.style.cursor,
      prevUserSelect: document.body.style.userSelect,
      removeWindowListeners: () => {
        window.removeEventListener('blur', handleWindowBlur);
        if (!hasCapture) {
          window.removeEventListener('pointermove', handleWindowMove);
          window.removeEventListener('pointerup', handleWindowEnd);
          window.removeEventListener('pointercancel', handleWindowEnd);
        }
      },
    };
    dragRef.current = drag;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    onStartResize();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) {
      return;
    }
    applyClientX(event.clientX);
  };

  const finishResize = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) {
      return;
    }
    cleanupDrag(event.currentTarget, true);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEY_LARGE_STEP_PX : KEY_STEP_PX;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = side === 'left' ? width - step : width + step;
      onEndResize(Math.round(Math.min(maxWidth, Math.max(minWidth, next))));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = side === 'left' ? width + step : width - step;
      onEndResize(Math.round(Math.min(maxWidth, Math.max(minWidth, next))));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onEndResize(minWidth);
    } else if (event.key === 'End') {
      event.preventDefault();
      onEndResize(maxWidth);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onReset();
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: <hr> não representa divisor vertical interativo com arraste/teclado
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      tabIndex={0}
      title={t('shell.resizeDoubleClickHint', { label })}
      className={
        isResizing
          ? 'panel-resize-handle panel-resize-handle--dragging'
          : 'panel-resize-handle'
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      onLostPointerCapture={finishResize}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
    />
  );
}
