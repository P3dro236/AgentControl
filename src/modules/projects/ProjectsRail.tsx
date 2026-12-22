import { type FormEvent, useState } from 'react';
import { FolderIcon } from '../../shared/components/Icons';
import { getSessionStatusLabel, useI18n } from '../../shared/i18n';
import type { ProjectRecord, SessionRecord } from '../../shared/ipc/contracts';

interface ProjectsRailProps {
  readonly open: boolean;
  readonly resizing?: boolean;
  readonly projects: readonly ProjectRecord[];
  readonly selectedProjectId: string | null;
  readonly sessions: readonly SessionRecord[];
  readonly selectedSessionId: string | null;
  readonly errorMessage: string | null;
  readonly onSelectProject: (projectId: string) => void;
  readonly onSelectSession: (sessionId: string | null) => void;
  readonly onPickProject: () => void;
  readonly onRegisterProjectPath: (rootPath: string) => Promise<boolean>;
}

export function ProjectsRail({
  open,
  resizing = false,
  projects,
  selectedProjectId,
  sessions,
  selectedSessionId,
  errorMessage,
  onSelectProject,
  onSelectSession,
  onPickProject,
  onRegisterProjectPath,
}: ProjectsRailProps) {
  const { locale, t } = useI18n();
  const [manualOpen, setManualOpen] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [sessionFilter, setSessionFilter] = useState('');
  const [prevProjectId, setPrevProjectId] = useState(selectedProjectId);
  if (prevProjectId !== selectedProjectId) {
    setPrevProjectId(selectedProjectId);
    setSessionFilter('');
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = manualPath.trim();
    if (trimmed.length === 0) {
      return;
    }
    const ok = await onRegisterProjectPath(trimmed);
    if (ok) {
      setManualPath('');
      setManualOpen(false);
    }
  };

  return (
    <aside
      id="workspace-left-rail"
      className={
        open
          ? resizing
            ? 'projects-rail projects-rail--resizing'
            : 'projects-rail'
          : 'projects-rail projects-rail--collapsed'
      }
      aria-label={t('projects.ariaLabel')}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="projects-rail-inner">
        <section className="rail-section">
          <div className="rail-section-row">
            <div className="rail-section-header">
              <FolderIcon size={14} />
              <h2 className="panel-heading">{t('projects.heading')}</h2>
            </div>
            <button
              type="button"
              className="rail-action-btn"
              onClick={onPickProject}
            >
              {t('projects.add')}
            </button>
          </div>

          <button
            type="button"
            className="rail-link-btn"
            aria-expanded={manualOpen}
            onClick={() => setManualOpen((open) => !open)}
          >
            {manualOpen
              ? t('projects.hideManualPath')
              : t('projects.showManualPath')}
          </button>

          {manualOpen && (
            <form className="rail-form" onSubmit={(e) => void handleSubmit(e)}>
              <input
                type="text"
                className="rail-input"
                aria-label={t('projects.pathAriaLabel')}
                placeholder={t('projects.pathPlaceholder')}
                value={manualPath}
                onChange={(event) => setManualPath(event.target.value)}
              />
              <button type="submit" className="rail-action-btn">
                {t('common.save')}
              </button>
            </form>
          )}

          {errorMessage && (
            <p className="rail-error" role="alert">
              {errorMessage}
            </p>
          )}

          {projects.length === 0 ? (
            <p className="rail-empty">{t('projects.empty')}</p>
          ) : (
            <ul className="rail-list">
              {projects.map((project) => {
                const selected = project.id === selectedProjectId;
                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      className={
                        selected
                          ? 'rail-item-btn rail-item-btn--active'
                          : 'rail-item-btn'
                      }
                      title={project.rootPath}
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => onSelectProject(project.id)}
                    >
                      <span className="rail-item-title">{project.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rail-section rail-section--history">
          <h2 className="panel-heading">{t('projects.sessionsHeading')}</h2>
          {!selectedProjectId ? (
            <p className="rail-empty">{t('common.selectProject')}</p>
          ) : sessions.length === 0 ? (
            <p className="rail-empty">{t('projects.sessionsEmpty')}</p>
          ) : (
            (() => {
              const q = sessionFilter.trim().toLowerCase();
              const filteredSessions = q
                ? sessions.filter(
                    (session) =>
                      session.id.toLowerCase().includes(q) ||
                      (session.title?.toLowerCase().includes(q) ?? false) ||
                      session.harness.toLowerCase().includes(q) ||
                      session.status.toLowerCase().includes(q) ||
                      getSessionStatusLabel(locale, session.status)
                        .toLowerCase()
                        .includes(q),
                  )
                : sessions;
              const showFilter =
                sessions.length > 3 || sessionFilter.trim().length > 0;
              return (
                <>
                  {showFilter && (
                    <input
                      type="search"
                      className="rail-input rail-session-filter"
                      aria-label={t('projects.filterAriaLabel')}
                      placeholder={t('projects.filterPlaceholder')}
                      value={sessionFilter}
                      onChange={(event) => setSessionFilter(event.target.value)}
                    />
                  )}
                  {filteredSessions.length === 0 ? (
                    <p className="rail-empty">
                      {t('projects.sessionsNoResults')}
                    </p>
                  ) : (
                    <ul className="rail-list">
                      {filteredSessions.map((session) => {
                        const selected = session.id === selectedSessionId;
                        return (
                          <li key={session.id}>
                            <button
                              type="button"
                              aria-current={selected ? 'true' : undefined}
                              title={session.title ?? session.id}
                              className={
                                selected
                                  ? 'session-item-btn session-item-btn--active'
                                  : 'session-item-btn'
                              }
                              onClick={() => onSelectSession(session.id)}
                            >
                              <div className="session-item-top">
                                <span className="rail-item-title">
                                  {session.title ?? session.id}
                                </span>
                                <span
                                  className={
                                    session.status === 'running'
                                      ? 'module-badge module-badge--active tabular'
                                      : 'module-badge tabular'
                                  }
                                >
                                  {getSessionStatusLabel(
                                    locale,
                                    session.status,
                                  )}
                                </span>
                              </div>
                              <div className="session-item-meta">
                                <span className="rail-item-sub tabular">
                                  {session.harness} · {session.eventCount}
                                </span>
                                {session.observedLate && (
                                  <span className="late-badge">
                                    {t('projects.observedLate')}
                                  </span>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              );
            })()
          )}
        </section>
      </div>
    </aside>
  );
}
