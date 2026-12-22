import { join, resolve } from 'node:path';
import type { CapturedProjectRoots } from '../transcript/nested-projects';
import {
  isPathWithinRoots,
  matchedRootLength,
} from '../transcript/source-files';
import { ConversationWorkspaces } from './conversation-workspaces';
import {
  type DiscoveredTranscript,
  PRODUCT_DIRS,
  readSampleText,
  SAMPLE_BYTES,
  textReferencesProjectRoot,
} from './session-discovery';

interface CachedAnswer {
  readonly rootsKey: string;
  readonly sampledBytes: number;
  readonly mentioned: boolean;
}

/** Decide de qual projeto é cada conversa do Antigravity. */
export class TranscriptOwnership {
  readonly #platform: string;
  readonly #workspaces: ReadonlyMap<string, ConversationWorkspaces>;
  readonly #mentions = new Map<string, CachedAnswer>();

  constructor(geminiHomeDir: string, platform: string) {
    this.#platform = platform;
    this.#workspaces = new Map(
      PRODUCT_DIRS.map((product) => [
        product,
        new ConversationWorkspaces(
          join(resolve(geminiHomeDir), product),
          platform,
        ),
      ]),
    );
  }

  belongsTo(
    transcript: DiscoveredTranscript,
    projectId: string,
    roots: CapturedProjectRoots,
  ): boolean {
    const workspaces = this.#workspaces
      .get(transcript.product)
      ?.find(transcript.conversationId);
    if (!workspaces) {
      return this.#mentionsProject(transcript, projectId, roots);
    }
    const strongestMatch = (candidates: readonly string[]) =>
      Math.max(
        ...workspaces.map((path) =>
          matchedRootLength(path, candidates, this.#platform),
        ),
      );
    const ownMatch = strongestMatch(roots.own);
    if (ownMatch >= 0) {
      return ownMatch >= strongestMatch(roots.others);
    }
    // A conversa abriu uma pasta acima do projeto: vale se ela trabalhou nele.
    const openedParentFolder = roots.own.some((root) =>
      isPathWithinRoots(root, workspaces, this.#platform),
    );
    return (
      openedParentFolder && this.#mentionsProject(transcript, projectId, roots)
    );
  }

  /** Procura o caminho do projeto no início do transcript, sem reler o que já foi visto. */
  #mentionsProject(
    transcript: DiscoveredTranscript,
    projectId: string,
    roots: CapturedProjectRoots,
  ): boolean {
    const cacheKey = `${projectId}:${transcript.transcriptPath}`;
    const rootsKey = JSON.stringify(roots);
    const sampledBytes = Math.min(transcript.fileSize, SAMPLE_BYTES);
    const cached = this.#mentions.get(cacheKey);
    if (cached?.rootsKey === rootsKey && cached.sampledBytes === sampledBytes) {
      return cached.mentioned;
    }
    const sample = readSampleText(transcript.transcriptPath);
    const mentioned =
      sample !== null && this.#sampleMentionsProject(sample, roots);
    this.#mentions.set(cacheKey, { rootsKey, sampledBytes, mentioned });
    return mentioned;
  }

  #sampleMentionsProject(sample: string, roots: CapturedProjectRoots): boolean {
    const mentions = (candidates: readonly string[]) =>
      candidates.some((root) =>
        textReferencesProjectRoot(sample, root, this.#platform),
      );
    const nestedRoots = roots.others.filter((other) =>
      isPathWithinRoots(other, roots.own, this.#platform),
    );
    return mentions(roots.own) && !mentions(nestedRoots);
  }
}
