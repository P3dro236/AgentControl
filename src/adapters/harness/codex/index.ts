import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AdapterCapabilities } from '../../../core/domain/integration';
import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';
import { LOCAL_TRANSCRIPT_CAPABILITIES } from '../shared';
import {
  PassiveTranscriptAdapter,
  type PassiveTranscriptAdapterOptions,
} from '../transcript/passive-transcript-adapter';
import { CodexSessionDiscovery } from './session-discovery';
import {
  CODEX_ADAPTER_VERSION,
  type CodexState,
  createCodexState,
  isCodexTurnFinished,
  parseCodexRecord,
} from './transcript-parser';

export const CODEX_CAPABILITIES: AdapterCapabilities =
  LOCAL_TRANSCRIPT_CAPABILITIES;

export const codexAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'codex',
  displayName: 'Codex',
  plannedPhase: 8,
  capabilities: CODEX_CAPABILITIES,
};

export interface CodexAdapterOptions extends PassiveTranscriptAdapterOptions {
  /** Padrão: `CODEX_HOME` ou `~/.codex`. */
  readonly codexHome?: string;
}

export function createCodexAdapter(
  options: CodexAdapterOptions,
): PassiveTranscriptAdapter<CodexState> {
  const codexHome =
    options.codexHome ??
    (process.env.CODEX_HOME?.trim() || join(homedir(), '.codex'));
  const discovery = new CodexSessionDiscovery(codexHome, options.platform);
  return new PassiveTranscriptAdapter<CodexState>(
    {
      id: 'codex',
      displayName: 'Codex',
      adapterVersion: CODEX_ADAPTER_VERSION,
      // `v2`: recupera o consumo de tokens das sessões antigas.
      cursorNamespace: 'codex:transcript:v2',
      previousCursorNamespaces: ['codex:transcript'],
      previousAdapterVersion: '0.1.0',
      capabilities: CODEX_CAPABILITIES,
      installationPaths: [
        join(codexHome, 'sessions'),
        join(codexHome, 'archived_sessions'),
      ],
      discover: (project) => discovery.discover(project),
      createState: createCodexState,
      parse: parseCodexRecord,
      isTurnFinished: isCodexTurnFinished,
    },
    options,
  );
}
