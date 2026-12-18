import { FolderIcon } from '../../shared/components/Icons';

export function ProjectsRail() {
  return (
    <aside className="projects-rail" aria-label="Projetos e histórico">
      <section className="rail-section">
        <div className="rail-section-header">
          <FolderIcon size={14} />
          <h2 className="panel-heading">Projetos</h2>
        </div>
        <p className="rail-empty">
          Nenhum projeto registrado. Registro e descoberta local entram na Fase
          1.
        </p>
      </section>

      <section className="rail-section rail-section--history">
        <h2 className="panel-heading">Histórico de sessões</h2>
        <p className="rail-empty">
          Sem sessões gravadas. O histórico permanece local e sem replay
          animado.
        </p>
      </section>
    </aside>
  );
}
