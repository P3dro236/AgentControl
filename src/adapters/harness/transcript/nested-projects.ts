import type { IntegrationHarnessId } from '../../../core/domain/integration';
import {
  listProjectRoots,
  type ProjectRecord,
} from '../../../core/domain/project';
import type { PersistencePort } from '../../../core/ports/persistence-port';
import { projectRootCandidates } from './source-files';

export interface CapturedProjectRoots {
  readonly own: readonly string[];
  /** Raízes dos demais projetos que também capturam este harness. */
  readonly others: readonly string[];
}

function listRoots(project: ProjectRecord): readonly string[] {
  return listProjectRoots(project).flatMap(projectRootCandidates);
}

/** Uma sessão pertence ao projeto capturado mais específico que contém a pasta dela. */
export function resolveCapturedProjectRoots(
  persistence: Pick<PersistencePort, 'projects' | 'integrations'>,
  project: ProjectRecord,
  harness: IntegrationHarnessId,
): CapturedProjectRoots {
  return {
    own: listRoots(project),
    others: persistence.projects
      .listAll()
      .filter(
        ({ id }) =>
          id !== project.id &&
          persistence.integrations.findByProjectAndHarness(id, harness)
            ?.enabled,
      )
      .flatMap(listRoots),
  };
}
