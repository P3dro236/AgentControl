import type {
  ImprovementRecommendation,
  ProjectAnalyticsOverview,
  SessionComparisonReport,
  SessionDurationKind,
  ToolMetricSummary,
} from './history-analytics';
import { type AppLocaleId, DEFAULT_APP_LOCALE } from './locale';
import {
  buildUsageComparisonRows,
  type UsageComparisonMetric,
} from './usage-format';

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

export function formatDurationKindLabel(
  kind: SessionDurationKind,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): string {
  if (locale === 'en-US') {
    if (kind === 'native') {
      return 'native';
    }
    if (kind === 'elapsed_active') {
      return 'in progress';
    }
    return 'observed span';
  }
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
  readonly locale?: AppLocaleId;
}): readonly ImprovementRecommendation[] {
  const locale = params.locale ?? DEFAULT_APP_LOCALE;
  const isEn = locale === 'en-US';
  const recs: ImprovementRecommendation[] = [];

  if (params.matchingSessionCount === 0) {
    return [
      {
        id: 'empty-scope',
        priority: 'informativa',
        title: isEn ? 'No sessions in scope' : 'Sem sessões no recorte',
        evidence: isEn
          ? '0 sessions match the active filters.'
          : '0 sessões correspondem aos filtros.',
        action: isEn
          ? 'Expand the date range or clear the filters.'
          : 'Amplie o período ou limpe os filtros.',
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
        title: isEn
          ? `Reduce failures in ${top.toolName}`
          : `Reduzir falhas em ${top.toolName}`,
        evidence: isEn
          ? `${top.failed}/${top.invocations} failures (${rateText}).`
          : `${top.failed}/${top.invocations} falhas (${rateText}).`,
        action: isEn
          ? `Review tool.failed events for ${top.toolName} in Event Search.`
          : `Revise eventos tool.failed de ${top.toolName} em Pesquisa de eventos.`,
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
      title: isEn
        ? 'Investigate failed sessions'
        : 'Investigar sessões com falha',
      evidence: isEn
        ? `${params.failedSessions} failed sessions (${formatPercent(params.terminalFailureRate)}) and ${params.totalAgentFailures} agent failures.`
        : `${params.failedSessions} sessões com falha (${formatPercent(params.terminalFailureRate)}) e ${params.totalAgentFailures} falhas de agente.`,
      action: isEn
        ? 'Compare a failed session with a completed one in Compare Runs.'
        : 'Compare uma sessão falha com uma concluída em Comparar execuções.',
    });
  }

  if (params.observedLateSessions > 0) {
    recs.push({
      id: 'observed-late',
      priority: 'media',
      title: isEn
        ? 'Enable capture before sessions start'
        : 'Ativar captura antes da sessão',
      evidence: isEn
        ? `${params.observedLateSessions}/${params.matchingSessionCount} sessions observed late.`
        : `${params.observedLateSessions}/${params.matchingSessionCount} sessões observadas tardiamente.`,
      action: isEn
        ? 'Enable hooks in Integration & Events to capture start and end.'
        : 'Ative os hooks em Integração e Eventos para capturar início e fim.',
    });
  }

  if (params.totalDiagnostics > 0) {
    recs.push({
      id: 'adapter-diagnostics',
      priority: 'media',
      title: isEn
        ? 'Review adapter diagnostics'
        : 'Revisar diagnósticos do adaptador',
      evidence: isEn
        ? `${params.totalDiagnostics} diagnostics in scope.`
        : `${params.totalDiagnostics} diagnósticos no recorte.`,
      action: isEn
        ? 'Filter Diagnostic in Event Search.'
        : 'Filtre Diagnóstico em Pesquisa de eventos.',
    });
  }

  const slowTool = params.tools
    .filter((t) => t.maxDurationMs !== null && t.maxDurationMs >= 30_000)
    .sort((a, b) => (b.maxDurationMs ?? 0) - (a.maxDurationMs ?? 0))[0];
  if (slowTool) {
    recs.push({
      id: `tool-latency-${slowTool.toolName}`,
      priority: 'informativa',
      title: isEn
        ? `High latency in ${slowTool.toolName}`
        : `Latência alta em ${slowTool.toolName}`,
      evidence: isEn
        ? `Max ${formatDurationMs(slowTool.maxDurationMs)} (avg ${formatDurationMs(slowTool.avgDurationMs)}).`
        : `Máx ${formatDurationMs(slowTool.maxDurationMs)} (média ${formatDurationMs(slowTool.avgDurationMs)}).`,
      action: isEn
        ? `Split long calls to ${slowTool.toolName}.`
        : `Divida chamadas longas de ${slowTool.toolName}.`,
    });
  }

  if (params.isTruncated) {
    recs.push({
      id: 'truncated-scan',
      priority: 'informativa',
      title: isEn ? 'Filter by date range' : 'Filtrar por período',
      evidence: isEn
        ? `Limit of ${MAX_ANALYTICS_EVENTS.toLocaleString(locale)} events reached.`
        : `Limite de ${MAX_ANALYTICS_EVENTS.toLocaleString(locale)} eventos atingido.`,
      action: isEn
        ? 'Use start/end dates to avoid truncation.'
        : 'Use datas inicial/final para evitar truncamento.',
    });
  }

  if (recs.length === 0) {
    recs.push({
      id: 'clean-scope',
      priority: 'informativa',
      title: isEn ? 'No failures in scope' : 'Sem falhas no recorte',
      evidence: isEn
        ? `${params.matchingSessionCount} sessions without failures or alerts.`
        : `${params.matchingSessionCount} sessões sem falhas ou alertas.`,
      action: isEn
        ? 'Use Compare Runs when changing rules or workflows.'
        : 'Use Comparar execuções ao alterar regras ou fluxos.',
    });
  }

  return recs;
}

function formatReportPriority(
  priority: ImprovementRecommendation['priority'],
  isEn: boolean,
): string {
  if (!isEn) {
    return priority.toUpperCase();
  }
  if (priority === 'alta') {
    return 'HIGH';
  }
  if (priority === 'media') {
    return 'MEDIUM';
  }
  return 'INFO';
}

export function buildOverviewMarkdownReport(
  overview: Omit<ProjectAnalyticsOverview, 'markdownReport'>,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): string {
  const isEn = locale === 'en-US';
  const lines: string[] = isEn
    ? [
        `# History & Metrics Report — ${sanitizeMarkdownInline(overview.projectName)}`,
        '',
        `- **Generated at:** ${overview.generatedAt}`,
        `- **Sessions analyzed:** ${overview.matchingSessionCount} of ${overview.totalSessionsInProject}`,
        `- **Events analyzed:** ${overview.analyzedEventCount}${overview.isTruncated ? ` *(truncated at limit of ${MAX_ANALYTICS_EVENTS.toLocaleString(locale)})*` : ''}`,
        `- **Completed / Failed / Running / Unknown:** ${overview.completedSessions} / ${overview.failedSessions} / ${overview.runningSessions} / ${overview.unknownSessions}`,
        `- **Failure rate (terminal):** ${formatPercent(overview.terminalFailureRate)}`,
        `- **Duration (median / avg / max):** ${formatDurationMs(overview.medianDurationMs)} / ${formatDurationMs(overview.avgDurationMs)} / ${formatDurationMs(overview.maxDurationMs)}`,
        `- **Tool invocations / Failures:** ${overview.totalToolInvocations} / ${overview.totalToolFailures}`,
        `- **Agent failures / Diagnostics:** ${overview.totalAgentFailures} / ${overview.totalDiagnostics}`,
      ]
    : [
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
      isEn
        ? `- **Caveat:** ${overview.observedLateSessions} session(s) were observed late (duration may reflect the observed span).`
        : `- **Ressalva:** ${overview.observedLateSessions} sessão(ões) foram observadas tardiamente (duração pode representar intervalo observado).`,
    );
  }
  if (overview.unassignedEventCount > 0) {
    lines.push(
      isEn
        ? `- **Events without an associated session:** ${overview.unassignedEventCount} (${overview.unassignedFileChangeCount} from filesystem/files).`
        : `- **Eventos sem sessão associada:** ${overview.unassignedEventCount} (${overview.unassignedFileChangeCount} de filesystem/arquivos).`,
    );
  }

  lines.push(
    '',
    isEn
      ? '> *Scope note: tokens and estimated cost are shown per session, in the graph and in the comparison. Skill performance metrics are not collected.*'
      : '> *Nota de escopo: tokens e custo estimado aparecem por sessão, no fluxo e na comparação. Métricas de desempenho de skills não são coletadas.*',
    '',
    isEn ? '## Most Used Tools' : '## Ferramentas mais utilizadas',
    '',
  );

  if (overview.tools.length === 0) {
    lines.push(
      isEn
        ? 'No tool invocations recorded in this scope.'
        : 'Nenhuma invocação de ferramenta registrada no recorte.',
    );
  } else {
    lines.push(
      isEn
        ? '| Tool | Invocations | Succeeded | Failed | Failure rate | Avg duration | Max duration |'
        : '| Ferramenta | Invocações | Sucesso | Falhas | Taxa de falha | Duração média | Duração máx |',
      '|---|---:|---:|---:|---:|---:|---:|',
    );
    for (const tool of overview.tools.slice(0, 20)) {
      lines.push(
        `| ${escapeMarkdownCell(tool.toolName)} | ${tool.invocations} | ${tool.succeeded} | ${tool.failed} | ${formatPercent(tool.failureRate)} | ${formatDurationMs(tool.avgDurationMs)} | ${formatDurationMs(tool.maxDurationMs)} |`,
      );
    }
  }

  lines.push(
    '',
    isEn
      ? '## Evidence-Based Improvement Plan'
      : '## Plano de Melhoria Baseado em Evidências',
    '',
  );
  for (const rec of overview.improvementRecommendations) {
    lines.push(
      `### [${formatReportPriority(rec.priority, isEn)}] ${sanitizeMarkdownInline(rec.title)}`,
      isEn
        ? `- **Evidence:** ${sanitizeMarkdownInline(rec.evidence)}`
        : `- **Evidência:** ${sanitizeMarkdownInline(rec.evidence)}`,
      isEn
        ? `- **Suggested action:** ${sanitizeMarkdownInline(rec.action)}`
        : `- **Ação sugerida:** ${sanitizeMarkdownInline(rec.action)}`,
      '',
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

const USAGE_METRIC_LABELS: Readonly<
  Record<UsageComparisonMetric, { readonly en: string; readonly pt: string }>
> = {
  tokens: {
    en: 'New tokens (with subagents)',
    pt: 'Tokens novos (com subagentes)',
  },
  cacheRead: { en: 'Re-read from cache', pt: 'Relido do cache' },
  cost: { en: 'Estimated cost', pt: 'Custo estimado' },
  loops: { en: 'Suspected loops', pt: 'Possíveis loops' },
  loopTokens: { en: 'New tokens in loops', pt: 'Tokens novos em loops' },
};

function formatUsageRows(
  insights: SessionComparisonReport['insights'],
  locale: AppLocaleId,
): readonly string[] {
  if (!insights) {
    return [];
  }
  const isEn = locale === 'en-US';
  const noData = isEn ? 'no data' : 'sem dado';
  return buildUsageComparisonRows(
    insights.base,
    insights.candidate,
    locale,
  ).map(({ metric, base, candidate, delta }) => {
    const label = USAGE_METRIC_LABELS[metric][isEn ? 'en' : 'pt'];
    return `| ${label} | ${base ?? noData} | ${candidate ?? noData} | ${delta ?? '—'} |`;
  });
}

export function buildComparisonMarkdownReport(
  report: Omit<SessionComparisonReport, 'markdownReport'>,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): string {
  const isEn = locale === 'en-US';
  const baseLabel = sanitizeMarkdownInline(
    report.base.session.title ?? report.base.session.id,
  );
  const candLabel = sanitizeMarkdownInline(
    report.candidate.session.title ?? report.candidate.session.id,
  );

  const lines: string[] = isEn
    ? [
        `# Run Comparison — ${sanitizeMarkdownInline(report.projectName)}`,
        '',
        `- **Generated at:** ${report.generatedAt}`,
        `- **Session A (base):** ${baseLabel} (\`${sanitizeMarkdownInline(report.base.session.id).replace(/`/g, '')}\`, status \`${report.base.session.status}\`, duration ${formatDurationMs(report.base.durationMs)} — ${formatDurationKindLabel(report.base.durationKind, locale)})`,
        `- **Session B (target):** ${candLabel} (\`${sanitizeMarkdownInline(report.candidate.session.id).replace(/`/g, '')}\`, status \`${report.candidate.session.status}\`, duration ${formatDurationMs(report.candidate.durationMs)} — ${formatDurationKindLabel(report.candidate.durationKind, locale)})`,
        '',
      ]
    : [
        `# Comparação de Execuções — ${sanitizeMarkdownInline(report.projectName)}`,
        '',
        `- **Gerado em:** ${report.generatedAt}`,
        `- **Sessão A (base):** ${baseLabel} (\`${sanitizeMarkdownInline(report.base.session.id).replace(/`/g, '')}\`, status \`${report.base.session.status}\`, duração ${formatDurationMs(report.base.durationMs)} — ${formatDurationKindLabel(report.base.durationKind, locale)})`,
        `- **Sessão B (comparada):** ${candLabel} (\`${sanitizeMarkdownInline(report.candidate.session.id).replace(/`/g, '')}\`, status \`${report.candidate.session.status}\`, duração ${formatDurationMs(report.candidate.durationMs)} — ${formatDurationKindLabel(report.candidate.durationKind, locale)})`,
        '',
      ];

  if (report.caveats.length > 0) {
    lines.push(isEn ? '## Fidelity Caveats' : '## Ressalvas de Fidelidade', '');
    for (const caveat of report.caveats) {
      lines.push(`- ${sanitizeMarkdownInline(caveat)}`);
    }
    lines.push('');
  }

  lines.push(
    '## Deltas (B − A)',
    '',
    isEn
      ? '| Metric | Base (A) | Target (B) | Delta |'
      : '| Métrica | Base (A) | Comparada (B) | Delta |',
    '|---|---:|---:|---:|',
    `| ${isEn ? 'Duration' : 'Duração'} | ${formatDurationMs(report.base.durationMs)} | ${formatDurationMs(report.candidate.durationMs)} | ${formatSignedDurationMs(report.deltas.durationDeltaMs)} |`,
    `| ${isEn ? 'Events' : 'Eventos'} | ${report.base.session.eventCount} | ${report.candidate.session.eventCount} | ${formatSignedNumber(report.deltas.eventCountDelta)} |`,
    `| ${isEn ? 'Tool invocations' : 'Invocações de ferramentas'} | ${report.base.toolInvocationCount} | ${report.candidate.toolInvocationCount} | ${formatSignedNumber(report.deltas.toolInvocationDelta)} |`,
    `| ${isEn ? 'Tool failures' : 'Falhas de ferramenta'} | ${report.base.toolFailedCount} | ${report.candidate.toolFailedCount} | ${formatSignedNumber(report.deltas.toolFailureDelta)} |`,
    `| ${isEn ? 'Agent failures' : 'Falhas de agente'} | ${report.base.agentFailureCount} | ${report.candidate.agentFailureCount} | ${formatSignedNumber(report.deltas.agentFailureDelta)} |`,
    `| ${isEn ? 'Subagents' : 'Subagentes'} | ${report.base.subagentCount} | ${report.candidate.subagentCount} | ${formatSignedNumber(report.deltas.subagentCountDelta)} |`,
    `| ${isEn ? 'Delegations' : 'Delegações'} | ${report.base.delegationCount} | ${report.candidate.delegationCount} | ${formatSignedNumber(report.deltas.delegationCountDelta)} |`,
    `| ${isEn ? 'Messages' : 'Mensagens'} | ${report.base.messageCount} | ${report.candidate.messageCount} | ${formatSignedNumber(report.deltas.messageCountDelta)} |`,
    `| ${isEn ? 'Touched files' : 'Arquivos tocados'} | ${report.base.fileChangeCount} | ${report.candidate.fileChangeCount} | ${formatSignedNumber(report.deltas.fileChangeDelta)} |`,
    ...formatUsageRows(report.insights, locale),
    '',
  );

  if (report.toolComparisons.length > 0) {
    lines.push(
      isEn ? '## Comparison by Tool' : '## Comparação por Ferramenta',
      '',
      isEn
        ? '| Tool | Invocations A | Invocations B | Delta | Failures A | Failures B | Avg A | Avg B |'
        : '| Ferramenta | Invocações A | Invocações B | Delta | Falhas A | Falhas B | Média A | Média B |',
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
    isEn ? '## Touched Files' : '## Arquivos Tocados',
    '',
    isEn
      ? `- **In both:** ${report.files.shared.length}`
      : `- **Em ambas:** ${report.files.shared.length}`,
    isEn
      ? `- **Only in A:** ${report.files.onlyBase.length}`
      : `- **Somente em A:** ${report.files.onlyBase.length}`,
    isEn
      ? `- **Only in B:** ${report.files.onlyCandidate.length}`
      : `- **Somente em B:** ${report.files.onlyCandidate.length}`,
    '',
    isEn
      ? '## Evidence-Based Improvement Plan'
      : '## Plano de Melhoria Baseado em Evidências',
    '',
  );

  for (const rec of report.recommendations) {
    lines.push(
      `### [${formatReportPriority(rec.priority, isEn)}] ${sanitizeMarkdownInline(rec.title)}`,
      isEn
        ? `- **Evidence:** ${sanitizeMarkdownInline(rec.evidence)}`
        : `- **Evidência:** ${sanitizeMarkdownInline(rec.evidence)}`,
      isEn
        ? `- **Suggested action:** ${sanitizeMarkdownInline(rec.action)}`
        : `- **Ação sugerida:** ${sanitizeMarkdownInline(rec.action)}`,
      '',
    );
  }

  return `${lines.join('\n').trim()}\n`;
}
