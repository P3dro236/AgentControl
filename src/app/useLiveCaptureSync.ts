import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AgentControlBridge,
  INTEGRATION_HARNESS_IDS,
  type IntegrationHarnessId,
} from '../shared/ipc/contracts';

export type LiveCaptureState = 'live' | 'paused' | 'manual' | 'attention';

const BASE_POLL_MS = 4000;
const ERROR_BACKOFF_MS = [8000, 16000, 30000] as const;

const NO_HARNESSES: readonly IntegrationHarnessId[] = [];

/** Harnesses com captura autorizada para o projeto; falhas isoladas são ignoradas. */
async function listEnabledHarnesses(
  bridge: AgentControlBridge,
  projectId: string,
): Promise<readonly IntegrationHarnessId[]> {
  const results = await Promise.allSettled(
    INTEGRATION_HARNESS_IDS.map((harness) =>
      bridge.getIntegrationStatus(harness, { projectId }),
    ),
  );
  return INTEGRATION_HARNESS_IDS.filter((_, index) => {
    const result = results[index];
    return (
      result?.status === 'fulfilled' &&
      result.value.ok &&
      result.value.data.integration !== null
    );
  });
}

interface UseLiveCaptureSyncOptions {
  readonly projectId: string | null;
  readonly onSynced: (projectId: string) => void;
}

interface UseLiveCaptureSyncResult {
  readonly harnesses: readonly IntegrationHarnessId[];
  /** Falso enquanto as integrações do projeto atual ainda são descobertas. */
  readonly harnessesReady: boolean;
  readonly state: LiveCaptureState;
  readonly paused: boolean;
  readonly togglePause: () => void;
  readonly refreshIntegration: () => void;
}

export function useLiveCaptureSync({
  projectId,
  onSynced,
}: UseLiveCaptureSyncOptions): UseLiveCaptureSyncResult {
  const [harnesses, setHarnesses] =
    useState<readonly IntegrationHarnessId[]>(NO_HARNESSES);
  const [discoveredProjectId, setDiscoveredProjectId] = useState<string | null>(
    null,
  );
  const hasIntegration = harnesses.length > 0;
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
      setHarnesses(NO_HARNESSES);
      return;
    }
    void listEnabledHarnesses(bridge, currentProjectId).then((enabled) => {
      if (
        statusRequestIdRef.current === reqId &&
        projectIdRef.current === currentProjectId
      ) {
        setDiscoveredProjectId(currentProjectId);
        // Mantém a referência quando nada mudou para não reiniciar o ciclo.
        setHarnesses((current) =>
          current.join() === enabled.join() ? current : enabled,
        );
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

  // Descobre quais integrações estão habilitadas para o projeto atual.
  useEffect(() => {
    const reqId = statusRequestIdRef.current + 1;
    statusRequestIdRef.current = reqId;
    errorCountRef.current = 0;
    setHasError(false);
    setHarnesses(NO_HARNESSES);

    const bridge = window.agentControl;
    if (!projectId || !bridge) {
      return undefined;
    }

    void listEnabledHarnesses(bridge, projectId).then((enabled) => {
      if (statusRequestIdRef.current === reqId) {
        setHarnesses(enabled);
        setDiscoveredProjectId(projectId);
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
        const results = await Promise.allSettled(
          harnesses.map((harness) =>
            bridge.syncIntegration(harness, { projectId }),
          ),
        );
        if (!active) {
          return;
        }
        // Uma captura com falha não impede as demais de atualizar a tela.
        const failed = results.some(
          (result) => result.status === 'rejected' || !result.value.ok,
        );
        const accepted = results.some(
          (result) =>
            result.status === 'fulfilled' &&
            result.value.ok &&
            result.value.data.eventsAccepted > 0,
        );
        setHasError(failed);
        if (failed) {
          errorCountRef.current += 1;
          const idx = Math.min(
            errorCountRef.current - 1,
            ERROR_BACKOFF_MS.length - 1,
          );
          nextDelay = ERROR_BACKOFF_MS[idx] ?? 30000;
        } else {
          errorCountRef.current = 0;
        }
        if (accepted) {
          onSyncedRef.current(projectId);
        }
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
  }, [projectId, harnesses, hasIntegration, paused, clearTimer]);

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

  const harnessesReady = discoveredProjectId === projectId;

  return {
    harnesses,
    harnessesReady,
    state,
    paused,
    togglePause,
    refreshIntegration,
  };
}
