export type ModuleStatus = 'active-foundation' | 'active' | 'planned';

export type ArchitectureModuleId =
  | 'projects'
  | 'integration-manager'
  | 'ingestion'
  | 'adapters'
  | 'event-core'
  | 'file-observer'
  | 'session-graph'
  | 'history-analytics'
  | 'context-manager'
  | 'skills-manager'
  | 'ai-gateway'
  | 'persistence';

export interface ArchitectureModuleDescriptor {
  readonly id: ArchitectureModuleId;
  readonly name: string;
  readonly responsibility: string;
  readonly roadmapPhase: number;
  readonly status: ModuleStatus;
}

export const ARCHITECTURE_MODULES: readonly ArchitectureModuleDescriptor[] = [
  {
    id: 'persistence',
    name: 'Persistence',
    responsibility: 'Armazenamento transacional local e migracoes versionadas.',
    roadmapPhase: 0,
    status: 'active-foundation',
  },
  {
    id: 'projects',
    name: 'Projects',
    responsibility: 'Registro, descoberta e configuracao por projeto.',
    roadmapPhase: 1,
    status: 'active',
  },
  {
    id: 'ingestion',
    name: 'Ingestion',
    responsibility: 'Leitura incremental de fontes locais com cursor.',
    roadmapPhase: 1,
    status: 'active',
  },
  {
    id: 'event-core',
    name: 'Event Core',
    responsibility: 'Validacao runtime, correlacao, deduplicacao e roteamento.',
    roadmapPhase: 1,
    status: 'active',
  },
  {
    id: 'file-observer',
    name: 'File Observer',
    responsibility: 'Observacao de mudancas no sistema de arquivos.',
    roadmapPhase: 1,
    status: 'active',
  },
  {
    id: 'integration-manager',
    name: 'Integration Manager',
    responsibility: 'Instalacao autorizada de adaptadores e diagnostico.',
    roadmapPhase: 2,
    status: 'planned',
  },
  {
    id: 'adapters',
    name: 'Adapters',
    responsibility:
      'Traducao de eventos especificos de harnesses para canonicos.',
    roadmapPhase: 2,
    status: 'planned',
  },
  {
    id: 'session-graph',
    name: 'Session Graph',
    responsibility:
      'Projecao de eventos em nos de agentes, ferramentas e arestas.',
    roadmapPhase: 3,
    status: 'planned',
  },
  {
    id: 'context-manager',
    name: 'Context Manager',
    responsibility:
      'Estrutura Markdown, onboarding e validacao de consistencia.',
    roadmapPhase: 4,
    status: 'planned',
  },
  {
    id: 'skills-manager',
    name: 'Skills Manager',
    responsibility:
      'Biblioteca global/projeto, editor visual/Raw e terminal real.',
    roadmapPhase: 5,
    status: 'planned',
  },
  {
    id: 'ai-gateway',
    name: 'AI Gateway',
    responsibility: 'Integracao opcional com provedores externos de IA.',
    roadmapPhase: 6,
    status: 'planned',
  },
  {
    id: 'history-analytics',
    name: 'History / Analytics',
    responsibility: 'Consulta historica, metricas e comparacao de execucoes.',
    roadmapPhase: 7,
    status: 'planned',
  },
] as const;
