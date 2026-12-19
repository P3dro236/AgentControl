import { useCallback, useEffect, useRef, useState } from 'react';

export type LiveCaptureState = 'live' | 'paused' | 'manual' | 'attention';

const BASE_POLL_MS = 4000;
const ERROR_BACKOFF_MS = [8000, 16000, 30000] as const;

interface UseLiveCaptureSyncOptions {
  readonly projectId: string | null;
  readonly onSynced: (projectId: string) => void;
}

interface UseLiveCaptureSyncResult {
  readonly state: LiveCaptureState;
  readonly paused: boolean;
  readonly togglePause: () => void;
  readonly refreshIntegration: () => void;
}

export function useLiveCaptureSync({
  projectId,
  onSynced,
}: UseLiveCaptureSyncOptions): UseLiveCaptureSyncResult {
  const [hasIntegration, setHasIntegration] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hasError, setHasError] = useState(false);

  const inFlightRef = useRef(false);
  const errorCountRef = useRef(0);
  const statusRequestIdRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const refreshIntegration = useCallback(() => {
    const bridge = window.agentControl;
    const currentProjectId = projectIdRef.current;
    const reqId = statusRequestIdRef.current + 1;
    statusRequestIdRef.current = reqId;
    if (!currentProjectId || !bridge) {
      setHasIntegration(false);
      return;
    }
    bridge
      .getAntigravityStatus({ projectId: currentProjectId })
      .then((res) => {
        if (
          statusRequestIdRef.current === reqId &&
          projectIdRef.current === currentProjectId
        ) {
          setHasIntegration(res.ok && res.data.integration !== null);
        }
      })
      .catch(() => {
        if (
          statusRequestIdRef.current === reqId &&
          projectIdRef.current === currentProjectId
        ) {
          setHasIntegration(false);
        }
      });
  }, []);

  const togglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      if (!next) {
        errorCountRef.current = 0;
        setHasError(false);
      }
      return next;
    });
  }, []);

  // Verifica se a integração Antigravity está habilitada para o projeto atual.
  useEffect(() => {
    const reqId = statusRequestIdRef.current + 1;
    statusRequestIdRef.current = reqId;
    errorCountRef.current = 0;
    setHasError(false);
    setHasIntegration(false);

    const bridge = window.agentControl;
    if (!projectId || !bridge) {
      return undefined;
    }

    bridge
      .getAntigravityStatus({ projectId })
      .then((res) => {
        if (statusRequestIdRef.current !== reqId) {
          return;
        }
        setHasIntegration(res.ok && res.data.integration !== null);
      })
      .catch(() => {
        if (statusRequestIdRef.current === reqId) {
          setHasIntegration(false);
        }
      });

    return () => {
      if (statusRequestIdRef.current === reqId) {
        statusRequestIdRef.current += 1;
      }
    };
  }, [projectId]);

  // Loop incremental de polling com pausa por visibilidade e backoff exponencial.
  useEffect(() => {
    const bridge = window.agentControl;
    if (!projectId || !hasIntegration || paused || !bridge) {
      clearTimer();
      return undefined;
    }

    let active = true;

    const scheduleNext = (delayMs: number) => {
      clearTimer();
      if (!active || document.hidden) {
        return;
      }
      timerRef.current = setTimeout(() => {
        void runSync();
      }, delayMs);
    };

    const runSync = async () => {
      if (!active || document.hidden) {
        return;
      }
      if (inFlightRef.current) {
        // Evita deadlock permanente quando o efeito reinicia com uma requisição anterior ainda em voo.
        scheduleNext(BASE_POLL_MS);
        return;
      }
      inFlightRef.current = true;
      let nextDelay = BASE_POLL_MS;

      try {
        const res = await bridge.syncAntigravity({ projectId });
        if (!active) {
          return;
        }
        if (res.ok) {
          errorCountRef.current = 0;
          setHasError(false);
          if (res.data.eventsAccepted > 0) {
            onSyncedRef.current(projectId);
          }
        } else {
          errorCountRef.current += 1;
          setHasError(true);
          const idx = Math.min(
            errorCountRef.current - 1,
            ERROR_BACKOFF_MS.length - 1,
          );
          nextDelay = ERROR_BACKOFF_MS[idx] ?? 30000;
        }
      } catch {
        if (!active) {
          return;
        }
        errorCountRef.current += 1;
        setHasError(true);
        const idx = Math.min(
          errorCountRef.current - 1,
          ERROR_BACKOFF_MS.length - 1,
        );
        nextDelay = ERROR_BACKOFF_MS[idx] ?? 30000;
      } finally {
        inFlightRef.current = false;
        if (active) {
          scheduleNext(nextDelay);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (!active) {
        return;
      }
      if (document.hidden) {
        clearTimer();
      } else {
        scheduleNext(BASE_POLL_MS);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!document.hidden) {
      scheduleNext(BASE_POLL_MS);
    }

    return () => {
      active = false;
      clearTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [projectId, hasIntegration, paused, clearTimer]);

  let state: LiveCaptureState = 'manual';
  if (projectId && hasIntegration) {
    if (paused) {
      state = 'paused';
    } else if (hasError) {
      state = 'attention';
    } else {
      state = 'live';
    }
  }

  return { state, paused, togglePause, refreshIntegration };
}
