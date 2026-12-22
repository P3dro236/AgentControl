import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AgentControlBridge,
  INTEGRATION_HARNESS_IDS,
  type IntegrationHarnessId,
} from '../shared/ipc/contracts';

export type LiveCaptureState = 'live' | 'paused' | 'manual' | 'attention';

const IDLE_POLL_MS = 3000;
/** Ritmo enquanto os agentes trabalham, para subagentes e respostas aparecerem logo. */
const ACTIVE_POLL_MS = 1000;
const ACTIVE_WINDOW_MS = 30_000;
/** Importação do histórico: a próxima parte vem logo, com respiro para a interface. */
const PENDING_POLL_MS = 100;
/** Durante a importação, a tela é recarregada no máximo neste intervalo. */
const PENDING_REFRESH_MS = 2000;
/** Espera ao menos este múltiplo da duração do ciclo, para não ocupar o processo principal. */
const MIN_IDLE_RATIO = 3;
/** Na importação basta ficar livre metade do tempo para a interface responder. */
const PENDING_IDLE_RATIO = 1;
const ERROR_BACKOFF_MS = [8000, 16000, 30000] as const;

interface HarnessBackoff {
  readonly failures: number;
  readonly retryAt: number;
}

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
  const backoffRef = useRef(new Map<IntegrationHarnessId, HarnessBackoff>());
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
        backoffRef.current.clear();
        setHasError(false);
      }
      return next;
    });
  }, []);

  // Descobre quais integrações estão habilitadas para o projeto atual.
  useEffect(() => {
    const reqId = statusRequestIdRef.current + 1;
    statusRequestIdRef.current = reqId;
    backoffRef.current.clear();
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
    let activeUntil = 0;
    let refreshPending = false;
    let lastRefreshAt = 0;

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
        scheduleNext(ACTIVE_POLL_MS);
        return;
      }
      inFlightRef.current = true;
      let nextDelay = IDLE_POLL_MS;

      try {
        const startedAt = Date.now();
        const backoff = backoffRef.current;
        // Só a captura que falhou espera; as demais seguem no ritmo normal.
        const due = harnesses.filter(
          (harness) => (backoff.get(harness)?.retryAt ?? 0) <= startedAt,
        );
        const results = await Promise.allSettled(
          due.map((harness) => bridge.syncIntegration(harness, { projectId })),
        );
        if (!active) {
          return;
        }
        const finishedAt = Date.now();
        let accepted = false;
        let hasPendingData = false;
        due.forEach((harness, index) => {
          const result = results[index];
          if (result?.status === 'fulfilled' && result.value.ok) {
            backoff.delete(harness);
            accepted ||= result.value.data.eventsAccepted > 0;
            hasPendingData ||= result.value.data.hasPendingData === true;
            return;
          }
          const failures = (backoff.get(harness)?.failures ?? 0) + 1;
          const waitMs =
            ERROR_BACKOFF_MS[Math.min(failures, ERROR_BACKOFF_MS.length) - 1] ??
            30_000;
          backoff.set(harness, { failures, retryAt: finishedAt + waitMs });
        });
        setHasError(backoff.size > 0);

        if (accepted) {
          activeUntil = finishedAt + ACTIVE_WINDOW_MS;
          refreshPending = true;
        }
        if (
          refreshPending &&
          (!hasPendingData || finishedAt - lastRefreshAt >= PENDING_REFRESH_MS)
        ) {
          refreshPending = false;
          lastRefreshAt = finishedAt;
          onSyncedRef.current(projectId);
        }
        nextDelay = Math.max(
          hasPendingData
            ? PENDING_POLL_MS
            : finishedAt < activeUntil
              ? ACTIVE_POLL_MS
              : IDLE_POLL_MS,
          (finishedAt - startedAt) *
            (hasPendingData ? PENDING_IDLE_RATIO : MIN_IDLE_RATIO),
        );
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
        scheduleNext(0);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!document.hidden) {
      scheduleNext(0);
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
