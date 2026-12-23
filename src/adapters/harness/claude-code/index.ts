import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AdapterCapabilities } from '../../../core/domain/integration';
import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';
import { LOCAL_TRANSCRIPT_CAPABILITIES } from '../shared';
import {
  PassiveTranscriptAdapter,
  type PassiveTranscriptAdapterOptions,
} from '../transcript/passive-transcript-adapter';
import { ClaudeCodeSessionDiscovery } from './session-discovery';
import {
  CLAUDE_CODE_ADAPTER_VERSION,
  type ClaudeCodeState,
  createClaudeCodeState,
  isClaudeCodeTurnFinished,
  parseClaudeCodeRecord,
} from './transcript-parser';

export const CLAUDE_CODE_CAPABILITIES: AdapterCapabilities =
  LOCAL_TRANSCRIPT_CAPABILITIES;

export const claudeCodeAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'claude-code',
  displayName: 'Claude Code',
  plannedPhase: 8,
  capabilities: CLAUDE_CODE_CAPABILITIES,
};

export interface ClaudeCodeAdapterOptions
  extends PassiveTranscriptAdapterOptions {
  /** Padrão: `CLAUDE_CONFIG_DIR` ou `~/.claude`. */
  readonly configDir?: string;
}

export function createClaudeCodeAdapter(
  options: ClaudeCodeAdapterOptions,
): PassiveTranscriptAdapter<ClaudeCodeState> {
  const configDir =
    options.configDir ??
    (process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude'));
  const discovery = new ClaudeCodeSessionDiscovery(configDir, options.platform);
  return new PassiveTranscriptAdapter<ClaudeCodeState>(
    {
      id: 'claude-code',
      displayName: 'Claude Code',
      adapterVersion: CLAUDE_CODE_ADAPTER_VERSION,
      // `v2` recuperou as respostas de `SubagentHandback`; `v3`, o consumo de tokens.
      cursorNamespace: 'claude-code:transcript:v3',
      previousCursorNamespaces: [
        'claude-code:transcript:v2',
        'claude-code:transcript',
      ],
      capabilities: CLAUDE_CODE_CAPABILITIES,
      installationPaths: [join(configDir, 'projects')],
      discover: (project) => discovery.discover(project),
      createState: createClaudeCodeState,
      parse: parseClaudeCodeRecord,
      isTurnFinished: isClaudeCodeTurnFinished,
    },
    options,
  );
}
