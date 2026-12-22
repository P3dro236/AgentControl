import { useState } from 'react';
import { useI18n } from '../../shared/i18n';
import type { ProjectRecord } from '../../shared/ipc/contracts';

interface ProjectFolderSectionProps {
  readonly project: ProjectRecord;
  readonly folderMissing: boolean;
  readonly onRelocated: (
    project: ProjectRecord,
    mergedProjectId?: string,
  ) => void;
}

/** Mostra a pasta do projeto e permite trocá-la sem perder o histórico. */
export function ProjectFolderSection({
  project,
  folderMissing,
  onRelocated,
}: ProjectFolderSectionProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingMerge, setPendingMerge] = useState<{
    readonly rootPath: string;
    readonly otherProjectName: string;
  } | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      await work();
    } catch {
      setErrorMessage(t('projectFolder.error'));
    } finally {
      setBusy(false);
    }
  };

  const relocate = async (rootPath: string, mergeExisting: boolean) => {
    const result = await window.agentControl?.relocateProject({
      projectId: project.id,
      rootPath,
      mergeExisting,
    });
    if (!result) {
      return;
    }
    if (!result.ok) {
      setPendingMerge(null);
      setErrorMessage(result.error.message);
    } else if (result.data.relocated) {
      setPendingMerge(null);
      onRelocated(result.data.project, result.data.mergedProjectId);
    } else {
      setPendingMerge({
        rootPath,
        otherProjectName: result.data.otherProjectName,
      });
    }
  };

  const handlePick = () =>
    run(async () => {
      setPendingMerge(null);
      const picked = await window.agentControl?.pickDirectory();
      if (!picked) {
        return;
      }
      if (!picked.ok) {
        setErrorMessage(picked.error.message);
      } else if (!picked.data.canceled && picked.data.directoryPath) {
        await relocate(picked.data.directoryPath, false);
      }
    });

  return (
    <div className="project-folder">
      {folderMissing && (
        <p className="token-warning" role="alert">
          {t('projectFolder.missing')}
        </p>
      )}
      <div className="project-folder-row">
        <span className="project-folder-path tabular" title={project.rootPath}>
          {t('projectFolder.current', { path: project.rootPath })}
        </span>
        <button
          type="button"
          className={
            folderMissing
              ? 'rail-action-btn rail-action-btn--primary'
              : 'rail-action-btn'
          }
          disabled={busy}
          onClick={() => void handlePick()}
        >
          {t('projectFolder.change')}
        </button>
      </div>
      {pendingMerge && (
        <div className="preview-box" role="alert">
          <p className="integration-detection">
            {t('projectFolder.mergeWarning', {
              path: pendingMerge.rootPath,
              other: pendingMerge.otherProjectName,
              current: project.name,
            })}
          </p>
          <div className="integration-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              disabled={busy}
              onClick={() =>
                void run(() => relocate(pendingMerge.rootPath, true))
              }
            >
              {t('projectFolder.mergeConfirm')}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={busy}
              onClick={() => setPendingMerge(null)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {errorMessage && (
        <p
          className="diagnostics-message diagnostics-message--error"
          role="alert"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
