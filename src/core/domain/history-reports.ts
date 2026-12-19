import type {
  ImprovementRecommendation,
  ProjectAnalyticsOverview,
  SessionComparisonReport,
  SessionDurationKind,
  ToolMetricSummary,
} from './history-analytics';

export const MAX_ANALYTICS_EVENTS = 25_000;

export function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return '—';
  }
  const rounded = Math.max(0, Math.round(ms));
  if (rounded < 1000) {
    return `${rounded} ms`;
  }
  const seconds = rounded / 1000;
  if (seconds < 59.95) {
    return `${seconds.toFixed(1)} s`;
  }
  const totalSeconds = Math.round(rounded / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const remSeconds = totalSeconds % 60;
  if (totalMinutes < 60) {
    return `${totalMinutes}m ${remSeconds}s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  return `${hours}h ${remMinutes}m`;
}

export function formatDurationKindLabel(kind: SessionDurationKind): string {
  if (kind === 'native') {
    return 'nativa';
  }
  if (kind === 'elapsed_active') {
    return 'em andamento';
  }
  return 'intervalo observado';
}

export function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) {
    return '—';
  }
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatSignedNumber(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function formatSignedDurationMs(value: number): string {
  if (value === 0) {
    return '0 ms';
  }
  return `${value > 0 ? '+' : '-'}${formatDurationMs(Math.abs(value))}`;
}

export function sanitizeMarkdownInline(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function escapeMarkdownCell(value: string): string {
  return sanitizeMarkdownInline(value).replace(/\|/g, '\\|');
}

export function buildOverviewRecommendations(params: {
  readonly matchingSessionCount: number;
  readonly failedSessions: number;
  readonly terminalFailureRate: number | null;
  readonly observedLateSessions: number;
  readonly totalDiagnostics: number;
  readonly totalAgentFailures: number;
  readonly tools: readonly ToolMetricSummary[];
  readonly isTruncated: boolean;
}): readonly ImprovementRecommendation[] {
  const recs: ImprovementRecommendation[] = [];

  if (params.matchingSessionCount === 0) {
    return [
      {
        id: 'empty-scope',
        priority: 'informativa',
        title: 'Sem sessões no recorte',
        evidence: '0 sessões correspondem aos filtros.',
        action: 'Amplie o período ou limpe os filtros.',
      },
    ];
  }

  const failingTools = params.tools
    .filter((t) => t.failed > 0)
    .sort((a, b) => {
      if (b.failed !== a.failed) {
        return b.failed - a.failed;
      }
      return (b.failureRate ?? 0) - (a.failureRate ?? 0);
    });

  if (failingTools.length > 0) {
    const top = failingTools[0];
    if (top) {
      const rateText = formatPercent(top.failureRate);
      const isHigh = top.failed >= 3 || (top.failureRate ?? 0) >= 0.25;
      recs.push({
        id: `tool-failure-${top.toolName}`,
        priority: isHigh ? 'alta' : 'media',
        title: `Reduzir falhas em ${top.toolName}`,
        evidence: `${top.failed}/${top.invocations} falhas (${rateText}).`,
        action: `Revise eventos tool.failed de ${top.toolName} em Pesquisa de eventos.`,
      });
    }
  }

  if (params.failedSessions > 0 || params.totalAgentFailures > 0) {
    recs.push({
      id: 'session-agent-failures',
      priority:
        params.failedSessions >= 2 || (params.terminalFailureRate ?? 0) >= 0.2
          ? 'alta'
          : 'media',
      title: 'Investigar sessões com falha',
      evidence: `${params.failedSessions} sessões com falha (${formatPercent(params.terminalFailureRate)}) e ${params.totalAgentFailures} falhas de agente.`,
      action:
        'Compare uma sessão falha com uma concluída em Comparar execuções.',
    });
  }

  if (params.observedLateSessions > 0) {
    recs.push({
      id: 'observed-late',
      priority: 'media',
      title: 'Ativar captura antes da sessão',
      evidence: `${params.observedLateSessions}/${params.matchingSessionCount} sessões observadas tardiamente.`,
      action:
        'Ative os hooks em Integração e Eventos para capturar início e fim.',
    });
  }

  if (params.totalDiagnostics > 0) {
    recs.push({
      id: 'adapter-diagnostics',
      priority: 'media',
      title: 'Revisar diagnósticos do adaptador',
      evidence: `${params.totalDiagnostics} diagnósticos no recorte.`,
      action: 'Filtre Diagnóstico em Pesquisa de eventos.',
    });
  }

  const slowTool = params.tools
    .filter((t) => t.maxDurationMs !== null && t.maxDurationMs >= 30_000)
    .sort((a, b) => (b.maxDurationMs ?? 0) - (a.maxDurationMs ?? 0))[0];
  if (slowTool) {
    recs.push({
      id: `tool-latency-${slowTool.toolName}`,
      priority: 'informativa',
      title: `Latência alta em ${slowTool.toolName}`,
      evidence: `Máx ${formatDurationMs(slowTool.maxDurationMs)} (média ${formatDurationMs(slowTool.avgDurationMs)}).`,
      action: `Divida chamadas longas de ${slowTool.toolName}.`,
    });
  }

  if (params.isTruncated) {
    recs.push({
      id: 'truncated-scan',
      priority: 'informativa',
      title: 'Filtrar por período',
      evidence: `Limite de ${MAX_ANALYTICS_EVENTS.toLocaleString('pt-BR')} eventos atingido.`,
      action: 'Use datas inicial/final para evitar truncamento.',
    });
  }

  if (recs.length === 0) {
    recs.push({
      id: 'clean-scope',
      priority: 'informativa',
      title: 'Sem falhas no recorte',
      evidence: `${params.matchingSessionCount} sessões sem falhas ou alertas.`,
      action: 'Use Comparar execuções ao alterar regras ou fluxos.',
    });
  }

  return recs;
}

export function buildOverviewMarkdownReport(
  overview: Omit<ProjectAnalyticsOverview, 'markdownReport'>,
): string {
  const lines: string[] = [
    `# Relatório de Histórico e Métricas — ${sanitizeMarkdownInline(overview.projectName)}`,
    '',
    `- **Gerado em:** ${overview.generatedAt}`,
    `- **Sessões analisadas:** ${overview.matchingSessionCount} de ${overview.totalSessionsInProject}`,
    `- **Eventos analisados:** ${overview.analyzedEventCount}${overview.isTruncated ? ` *(truncado no limite de ${MAX_ANALYTICS_EVENTS})*` : ''}`,
    `- **Concluídas / Falhas / Em andamento / Desconhecidas:** ${overview.completedSessions} / ${overview.failedSessions} / ${overview.runningSessions} / ${overview.unknownSessions}`,
    `- **Taxa de falha (encerradas):** ${formatPercent(overview.terminalFailureRate)}`,
    `- **Duração (mediana / média / máxima):** ${formatDurationMs(overview.medianDurationMs)} / ${formatDurationMs(overview.avgDurationMs)} / ${formatDurationMs(overview.maxDurationMs)}`,
    `- **Invocações de ferramentas / Falhas:** ${overview.totalToolInvocations} / ${overview.totalToolFailures}`,
    `- **Falhas de agente / Diagnósticos:** ${overview.totalAgentFailures} / ${overview.totalDiagnostics}`,
  ];

  if (overview.observedLateSessions > 0) {
    lines.push(
      `- **Ressalva:** ${overview.observedLateSessions} sessão(ões) foram observadas tardiamente (duração pode representar intervalo observado).`,
    );
  }
  if (overview.unassignedEventCount > 0) {
    lines.push(
      `- **Eventos sem sessão associada:** ${overview.unassignedEventCount} (${overview.unassignedFileChangeCount} de filesystem/arquivos).`,
    );
  }

  lines.push(
    '',
    '> *Nota de escopo: tokens, custo estimado e métricas de desempenho de skills não são coletados neste aplicativo.*',
    '',
    '## Ferramentas mais utilizadas',
    '',
  );

  if (overview.tools.length === 0) {
    lines.push('Nenhuma invocação de ferramenta registrada no recorte.');
  } else {
    lines.push(
      '| Ferramenta | Invocações | Sucesso | Falhas | Taxa de falha | Duração média | Duração máx |',
      '|---|---:|---:|---:|---:|---:|---:|',
    );
    for (const tool of overview.tools.slice(0, 20)) {
      lines.push(
        `| ${escapeMarkdownCell(tool.toolName)} | ${tool.invocations} | ${tool.succeeded} | ${tool.failed} | ${formatPercent(tool.failureRate)} | ${formatDurationMs(tool.avgDurationMs)} | ${formatDurationMs(tool.maxDurationMs)} |`,
      );
    }
  }

  lines.push('', '## Plano de Melhoria Baseado em Evidências', '');
  for (const rec of overview.improvementRecommendations) {
    lines.push(
      `### [${rec.priority.toUpperCase()}] ${sanitizeMarkdownInline(rec.title)}`,
      `- **Evidência:** ${sanitizeMarkdownInline(rec.evidence)}`,
      `- **Ação sugerida:** ${sanitizeMarkdownInline(rec.action)}`,
      '',
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

export function buildComparisonMarkdownReport(
  report: Omit<SessionComparisonReport, 'markdownReport'>,
): string {
  const baseLabel = sanitizeMarkdownInline(
    report.base.session.title ?? report.base.session.id,
  );
  const candLabel = sanitizeMarkdownInline(
    report.candidate.session.title ?? report.candidate.session.id,
  );

  const lines: string[] = [
    `# Comparação de Execuções — ${sanitizeMarkdownInline(report.projectName)}`,
    '',
    `- **Gerado em:** ${report.generatedAt}`,
    `- **Sessão A (base):** ${baseLabel} (\`${sanitizeMarkdownInline(report.base.session.id).replace(/`/g, '')}\`, status \`${report.base.session.status}\`, duração ${formatDurationMs(report.base.durationMs)} — ${formatDurationKindLabel(report.base.durationKind)})`,
    `- **Sessão B (comparada):** ${candLabel} (\`${sanitizeMarkdownInline(report.candidate.session.id).replace(/`/g, '')}\`, status \`${report.candidate.session.status}\`, duração ${formatDurationMs(report.candidate.durationMs)} — ${formatDurationKindLabel(report.candidate.durationKind)})`,
    '',
  ];

  if (report.caveats.length > 0) {
    lines.push('## Ressalvas de Fidelidade', '');
    for (const caveat of report.caveats) {
      lines.push(`- ${sanitizeMarkdownInline(caveat)}`);
    }
    lines.push('');
  }

  lines.push(
    '## Deltas (B − A)',
    '',
    '| Métrica | Base (A) | Comparada (B) | Delta |',
    '|---|---:|---:|---:|',
    `| Duração | ${formatDurationMs(report.base.durationMs)} | ${formatDurationMs(report.candidate.durationMs)} | ${formatSignedDurationMs(report.deltas.durationDeltaMs)} |`,
    `| Eventos | ${report.base.session.eventCount} | ${report.candidate.session.eventCount} | ${formatSignedNumber(report.deltas.eventCountDelta)} |`,
    `| Invocações de ferramentas | ${report.base.toolInvocationCount} | ${report.candidate.toolInvocationCount} | ${formatSignedNumber(report.deltas.toolInvocationDelta)} |`,
    `| Falhas de ferramenta | ${report.base.toolFailedCount} | ${report.candidate.toolFailedCount} | ${formatSignedNumber(report.deltas.toolFailureDelta)} |`,
    `| Falhas de agente | ${report.base.agentFailureCount} | ${report.candidate.agentFailureCount} | ${formatSignedNumber(report.deltas.agentFailureDelta)} |`,
    `| Subagentes | ${report.base.subagentCount} | ${report.candidate.subagentCount} | ${formatSignedNumber(report.deltas.subagentCountDelta)} |`,
    `| Delegações | ${report.base.delegationCount} | ${report.candidate.delegationCount} | ${formatSignedNumber(report.deltas.delegationCountDelta)} |`,
    `| Mensagens | ${report.base.messageCount} | ${report.candidate.messageCount} | ${formatSignedNumber(report.deltas.messageCountDelta)} |`,
    `| Arquivos tocados | ${report.base.fileChangeCount} | ${report.candidate.fileChangeCount} | ${formatSignedNumber(report.deltas.fileChangeDelta)} |`,
    '',
  );

  if (report.toolComparisons.length > 0) {
    lines.push(
      '## Comparação por Ferramenta',
      '',
      '| Ferramenta | Invocações A | Invocações B | Delta | Falhas A | Falhas B | Média A | Média B |',
      '|---|---:|---:|---:|---:|---:|---:|---:|',
    );
    for (const row of report.toolComparisons) {
      lines.push(
        `| ${escapeMarkdownCell(row.toolName)} | ${row.baseInvocations} | ${row.candidateInvocations} | ${formatSignedNumber(row.invocationDelta)} | ${row.baseFailed} | ${row.candidateFailed} | ${formatDurationMs(row.baseAvgDurationMs)} | ${formatDurationMs(row.candidateAvgDurationMs)} |`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## Arquivos Tocados',
    '',
    `- **Em ambas:** ${report.files.shared.length}`,
    `- **Somente em A:** ${report.files.onlyBase.length}`,
    `- **Somente em B:** ${report.files.onlyCandidate.length}`,
    '',
    '## Plano de Melhoria Baseado em Evidências',
    '',
  );

  for (const rec of report.recommendations) {
    lines.push(
      `### [${rec.priority.toUpperCase()}] ${sanitizeMarkdownInline(rec.title)}`,
      `- **Evidência:** ${sanitizeMarkdownInline(rec.evidence)}`,
      `- **Ação sugerida:** ${sanitizeMarkdownInline(rec.action)}`,
      '',
    );
  }

  return `${lines.join('\n').trim()}\n`;
}
