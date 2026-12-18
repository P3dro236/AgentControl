import { useCallback, useEffect, useRef, useState } from 'react';
import { FileCodeIcon } from '../../shared/components/Icons';
import type {
  GraphFileChangeItem,
  ProjectFileDiff,
  ProjectFileTree,
  ProjectRecord,
  ProjectTreeEntry,
} from '../../shared/ipc/contracts';

interface ProjectFilesPanelProps {
  readonly project: ProjectRecord | null;
  readonly fileChanges: readonly GraphFileChangeItem[];
  readonly initialSelectedPath?: string | null;
}

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${Math.round((bytes / 1024) * 10) / 10} KB`;
}

function changeIndicator(change: GraphFileChangeItem['change']): {
  readonly code: string;
  readonly label: string;
  readonly tone: 'add' | 'mod' | 'del';
} {
  if (change === 'created') {
    return { code: 'A', label: 'Adicionado', tone: 'add' };
  }
  if (change === 'deleted') {
    return { code: 'D', label: 'Removido', tone: 'del' };
  }
  if (change === 'renamed') {
    return { code: 'R', label: 'Renomeado', tone: 'mod' };
  }
  return { code: 'M', label: 'Modificado', tone: 'mod' };
}

function TreeNode({
  entry,
  selectedPath,
  changedPaths,
  onSelectFile,
}: {
  readonly entry: ProjectTreeEntry;
  readonly selectedPath: string | null;
  readonly changedPaths: ReadonlyMap<string, GraphFileChangeItem>;
  readonly onSelectFile: (relativePath: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);

  if (entry.kind === 'directory') {
    return (
      <li className="tree-item">
        <button
          type="button"
          className="tree-dir-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="tabular">{expanded ? '▾' : '▸'}</span>
          <span>{entry.name}</span>
        </button>
        {expanded && entry.children && entry.children.length > 0 && (
          <ul className="tree-list tree-list--nested">
            {entry.children.map((child) => (
              <TreeNode
                key={child.relativePath}
                entry={child}
                selectedPath={selectedPath}
                changedPaths={changedPaths}
                onSelectFile={onSelectFile}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const change = changedPaths.get(entry.relativePath);
  const indicator = change ? changeIndicator(change.change) : null;
  const selected = selectedPath === entry.relativePath;
  return (
    <li className="tree-item">
      <button
        type="button"
        aria-label={
          indicator ? `${entry.name} (${indicator.label})` : entry.name
        }
        className={
          selected ? 'tree-file-btn tree-file-btn--active' : 'tree-file-btn'
        }
        onClick={() => onSelectFile(entry.relativePath)}
      >
        <span className="tree-file-name tabular">{entry.name}</span>
        <span className="tree-file-meta tabular">
          {indicator && (
            <span
              className={`tree-change-badge tree-change-badge--${indicator.tone}`}
              title={indicator.label}
            >
              {indicator.code}
            </span>
          )}
          {formatBytes(entry.sizeBytes)}
        </span>
      </button>
    </li>
  );
}

export function ProjectFilesPanel({
  project,
  fileChanges,
  initialSelectedPath,
}: ProjectFilesPanelProps) {
  const [tree, setTree] = useState<ProjectFileTree | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(
    initialSelectedPath ?? null,
  );
  const [diff, setDiff] = useState<ProjectFileDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const treeReqRef = useRef(0);
  const diffReqRef = useRef(0);

  const loadTree = useCallback(async (projectId: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const reqId = treeReqRef.current + 1;
    treeReqRef.current = reqId;
    setTreeLoading(true);
    setTreeError(null);
    try {
      const res = await bridge.listProjectFiles({ projectId });
      if (treeReqRef.current !== reqId) {
        return;
      }
      if (!res.ok) {
        setTree(null);
        setTreeError(res.error.message);
      } else {
        setTree(res.data);
      }
    } catch {
      if (treeReqRef.current === reqId) {
        setTree(null);
        setTreeError('Erro inesperado ao carregar árvore do projeto.');
      }
    } finally {
      if (treeReqRef.current === reqId) {
        setTreeLoading(false);
      }
    }
  }, []);

  const loadDiff = useCallback(
    async (projectId: string, relativePath: string) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const reqId = diffReqRef.current + 1;
      diffReqRef.current = reqId;
      setDiffLoading(true);
      setDiffError(null);
      try {
        const res = await bridge.getProjectFileDiff({
          projectId,
          relativePath,
        });
        if (diffReqRef.current !== reqId) {
          return;
        }
        if (!res.ok) {
          setDiff(null);
          setDiffError(res.error.message);
        } else {
          setDiff(res.data);
        }
      } catch {
        if (diffReqRef.current === reqId) {
          setDiff(null);
          setDiffError('Erro inesperado ao consultar diff do arquivo.');
        }
      } finally {
        if (diffReqRef.current === reqId) {
          setDiffLoading(false);
        }
      }
    },
    [],
  );

  const projectId = project?.id ?? null;

  useEffect(() => {
    setTree(null);
    setTreeError(null);
    setDiff(null);
    setDiffError(null);
    setSelectedPath(null);
    diffReqRef.current += 1;
    if (!projectId) {
      return undefined;
    }
    void loadTree(projectId);
    return () => {
      treeReqRef.current += 1;
    };
  }, [projectId, loadTree]);

  useEffect(() => {
    if (!projectId || !initialSelectedPath) {
      return undefined;
    }
    setSelectedPath(initialSelectedPath);
    void loadDiff(projectId, initialSelectedPath);
    return () => {
      diffReqRef.current += 1;
    };
  }, [projectId, initialSelectedPath, loadDiff]);

  const handleSelectFile = (relativePath: string) => {
    setSelectedPath(relativePath);
    if (project) {
      void loadDiff(project.id, relativePath);
    }
  };

  if (!project) {
    return (
      <section className="files-empty" aria-label="Arquivos e diffs">
        <p className="diagnostics-message">
          Selecione um projeto para inspecionar arquivos e diffs.
        </p>
      </section>
    );
  }

  const changedPaths = new Map<string, GraphFileChangeItem>();
  for (const item of fileChanges) {
    if (!item.isExternalPath && !changedPaths.has(item.relativePath)) {
      changedPaths.set(item.relativePath, item);
    }
  }

  return (
    <section className="files-workspace" aria-label="Arquivos e diffs">
      <div className="files-sidebar">
        <div className="files-block">
          <div className="diagnostics-header">
            <h2 className="panel-heading">
              Alterações registradas ({fileChanges.length})
            </h2>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => void loadTree(project.id)}
            >
              Atualizar
            </button>
          </div>

          {fileChanges.length === 0 ? (
            <p className="diagnostics-message">Nenhuma alteração registrada.</p>
          ) : (
            <ul className="inspector-list files-changes-list">
              {fileChanges.map((item) => {
                const indicator = changeIndicator(item.change);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={item.isExternalPath}
                      className={
                        selectedPath === item.relativePath
                          ? 'change-row-btn change-row-btn--active'
                          : 'change-row-btn'
                      }
                      onClick={() => handleSelectFile(item.relativePath)}
                    >
                      <span className="change-row-path tabular">
                        {item.previousPath
                          ? `${item.previousPath} → ${item.relativePath}`
                          : item.relativePath}
                      </span>
                      <span className="change-row-badges">
                        <span
                          className={`tree-change-badge tree-change-badge--${indicator.tone} tabular`}
                          title={indicator.label}
                        >
                          {indicator.code} · {indicator.label}
                        </span>
                        <span
                          className={
                            item.source === 'harness'
                              ? 'source-badge source-badge--harness tabular'
                              : 'source-badge source-badge--fs tabular'
                          }
                        >
                          {item.source}
                        </span>
                        {item.fidelity === 'inferred' && (
                          <span className="fidelity-badge fidelity-badge--inferred tabular">
                            inferido
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="files-block files-block--tree">
          <h2 className="panel-heading">
            Árvore do projeto
            {tree ? ` (${tree.totalFiles} arquivos)` : ''}
          </h2>
          {treeLoading && (
            <p className="diagnostics-message" role="status">
              Carregando árvore…
            </p>
          )}
          {treeError && (
            <p
              className="diagnostics-message diagnostics-message--error"
              role="alert"
            >
              {treeError}
            </p>
          )}
          {tree?.truncated && (
            <p className="diagnostics-message" role="note">
              Árvore truncada no limite de 1.500 entradas / profundidade 6.
            </p>
          )}
          {tree && (
            <ul className="tree-list">
              {tree.entries.map((entry) => (
                <TreeNode
                  key={entry.relativePath}
                  entry={entry}
                  selectedPath={selectedPath}
                  changedPaths={changedPaths}
                  onSelectFile={handleSelectFile}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="diff-pane">
        <div className="diff-header">
          <div className="rail-section-header diff-header-title">
            <FileCodeIcon size={14} />
            <h2
              className={
                selectedPath
                  ? 'panel-heading diff-header-path'
                  : 'panel-heading'
              }
            >
              {selectedPath ? selectedPath : 'Visualizador de diff'}
            </h2>
          </div>
          {diff && diff.status === 'available' && (
            <span className="diff-stats tabular">
              {diff.baseLabel} → {diff.targetLabel} · +{diff.addedLines} −
              {diff.removedLines}
            </span>
          )}
        </div>

        {!selectedPath && (
          <p className="diagnostics-message">
            Selecione um arquivo para ver o diff em relação ao HEAD.
          </p>
        )}

        {diffLoading && (
          <p className="diagnostics-message" role="status">
            Calculando diff…
          </p>
        )}

        {diffError && (
          <p
            className="diagnostics-message diagnostics-message--error"
            role="alert"
          >
            {diffError}
          </p>
        )}

        {!diffLoading && diff && diff.status !== 'available' && (
          <div className="diff-state-card" role="note">
            <strong className="diff-state-title">
              {diff.status === 'unchanged'
                ? 'Sem alterações pendentes'
                : diff.status === 'binary'
                  ? 'Arquivo binário'
                  : diff.status === 'too-large'
                    ? 'Arquivo acima do limite'
                    : 'Diff indisponível'}
            </strong>
            <p className="diagnostics-message">{diff.message}</p>
          </div>
        )}

        {!diffLoading && diff && diff.status === 'available' && (
          <div className="diff-hunks">
            {diff.isDeleted && diff.hunks.length === 0 && (
              <p className="diagnostics-message">
                Arquivo vazio rastreado no HEAD foi removido do disco.
              </p>
            )}
            {diff.hunks.map((hunk) => (
              <div key={hunk.header} className="diff-hunk">
                <div className="diff-hunk-header tabular">{hunk.header}</div>
                <div className="diff-lines">
                  {hunk.lines.map((line) => (
                    <div
                      key={`${hunk.header}:${line.kind}:${line.oldLineNumber ?? '-'}:${line.newLineNumber ?? '-'}`}
                      className={
                        line.kind === 'add'
                          ? 'diff-line diff-line--add tabular'
                          : line.kind === 'remove'
                            ? 'diff-line diff-line--remove tabular'
                            : 'diff-line tabular'
                      }
                    >
                      <span className="diff-ln">
                        {line.oldLineNumber ?? ''}
                      </span>
                      <span className="diff-ln">
                        {line.newLineNumber ?? ''}
                      </span>
                      <span className="diff-sign">
                        {line.kind === 'add'
                          ? '+'
                          : line.kind === 'remove'
                            ? '−'
                            : ' '}
                      </span>
                      <span className="diff-code">{line.content}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
