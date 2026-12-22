import { describe, expect, it } from 'vitest';
import {
  buildMarkdownEditPrompt,
  buildSkillGenerationPrompt,
  buildSkillQuestionnairePrompt,
  normalizeOrRejectModelId,
  parseAdaptiveQuestionnaireOutput,
  parseGeneratedSkillOutput,
  parseMarkdownEditOutput,
} from '../../src/core/domain/ai';
import {
  buildGlobalOnboardingPrompt,
  buildProjectOnboardingPrompt,
} from '../../src/core/domain/context-memory';
import {
  buildComparisonMarkdownReport,
  buildOverviewMarkdownReport,
  buildOverviewRecommendations,
  formatDurationKindLabel,
} from '../../src/core/domain/history-reports';
import {
  APP_LOCALE_IDS,
  APP_LOCALE_SPECS,
  DEFAULT_APP_LOCALE,
  isAppLocaleId,
  parseAppLocale,
} from '../../src/core/domain/locale';
import { projectSessionGraph } from '../../src/core/domain/session-graph';
import { EN_US_MESSAGES } from '../../src/shared/i18n/en-US';
import {
  PT_BR_MESSAGES,
  type TranslationKey,
} from '../../src/shared/i18n/pt-BR';
import {
  formatBytesLocale,
  formatDurationMsLocale,
  formatInteger,
  formatPercentLocale,
  formatSignedDurationMsLocale,
  formatSignedNumberLocale,
  getActorDisplayLabel,
  getActorKindLabel,
  getActorPhaseLabel,
  getDurationKindLabel,
  getEdgeLabelLocale,
  getEventCategoryLabel,
  getEventFidelityLabel,
  getFileChangeLabel,
  getInvocationStatusLabel,
  getRecommendationPriorityLabel,
  getSessionStatusLabel,
  getSkillCategoryLabelLocale,
  getThemeLabel,
  translate,
} from '../../src/shared/i18n/translate';

function extractPlaceholders(template: string): readonly string[] {
  const matches = template.match(/\{(\w+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe('i18n domain and dictionaries', () => {
  it('validates and parses locale identifiers with pt-BR fallback', () => {
    expect(DEFAULT_APP_LOCALE).toBe('pt-BR');
    expect(APP_LOCALE_IDS).toEqual(['pt-BR', 'en-US']);
    expect(APP_LOCALE_SPECS.map((s) => s.id)).toEqual(['pt-BR', 'en-US']);
    expect(isAppLocaleId('pt-BR')).toBe(true);
    expect(isAppLocaleId('en-US')).toBe(true);
    expect(isAppLocaleId('fr-FR')).toBe(false);
    expect(isAppLocaleId(null)).toBe(false);
    expect(parseAppLocale('en-US')).toBe('en-US');
    expect(parseAppLocale('pt-BR')).toBe('pt-BR');
    expect(parseAppLocale('unknown')).toBe('pt-BR');
    expect(parseAppLocale(undefined)).toBe('pt-BR');
  });

  it('maintains 100% key parity, non-empty strings, and placeholder parity between pt-BR and en-US', () => {
    const ptKeys = Object.keys(PT_BR_MESSAGES) as TranslationKey[];
    const enKeys = Object.keys(EN_US_MESSAGES) as TranslationKey[];

    expect(enKeys.sort()).toEqual([...ptKeys].sort());
    expect(ptKeys.length).toBeGreaterThan(200);

    for (const key of ptKeys) {
      const ptValue = PT_BR_MESSAGES[key];
      const enValue = EN_US_MESSAGES[key];
      expect(ptValue.trim().length, `empty pt-BR key: ${key}`).toBeGreaterThan(
        0,
      );
      expect(enValue.trim().length, `empty en-US key: ${key}`).toBeGreaterThan(
        0,
      );
      expect(
        extractPlaceholders(enValue),
        `placeholder mismatch for key: ${key}`,
      ).toEqual(extractPlaceholders(ptValue));
    }
  });

  it('interpolates parameters in translate()', () => {
    expect(
      translate('pt-BR', 'monitoring.eventsHeading', {
        harness: 'Codex',
        count: 7,
      }),
    ).toBe('Eventos · Codex (7)');
    expect(
      translate('en-US', 'monitoring.eventsHeading', {
        harness: 'Codex',
        count: 7,
      }),
    ).toBe('Events · Codex (7)');
    expect(translate('en-US', 'graph.svgAria', { layout: 'radial' })).toBe(
      'Session graph using radial layout',
    );
  });

  it('formats numbers, bytes, percentages, and durations per locale', () => {
    expect(formatInteger('pt-BR', 1500)).toBe('1.500');
    expect(formatInteger('en-US', 1500)).toBe('1,500');
    expect(formatBytesLocale('pt-BR', 2048)).toBe('2,0 KB');
    expect(formatBytesLocale('en-US', 2048)).toBe('2.0 KB');
    expect(formatPercentLocale('pt-BR', 0.25)).toBe('25,0%');
    expect(formatPercentLocale('en-US', 0.25)).toBe('25.0%');
    expect(formatDurationMsLocale('pt-BR', 15_000)).toBe('15,0 s');
    expect(getSessionStatusLabel('pt-BR', 'completed')).toBe('concluída');
    expect(getSessionStatusLabel('en-US', 'completed')).toBe('completed');
    expect(formatDurationMsLocale('en-US', 15_000)).toBe('15.0 s');
    expect(formatSignedDurationMsLocale('en-US', 15_000)).toBe('+15.0 s');
    expect(formatSignedDurationMsLocale('en-US', -5_000)).toBe('−5.0 s');
    expect(formatSignedNumberLocale('en-US', 3)).toBe('+3');
    expect(formatSignedNumberLocale('en-US', -2)).toBe('-2');
  });

  it('translates domain helper values cleanly in both locales', () => {
    expect(getThemeLabel('pt-BR', 'dark')).toBe('Escuro');
    expect(getThemeLabel('en-US', 'dark')).toBe('Dark');
    expect(getFileChangeLabel('pt-BR', 'created')).toBe('Adicionado');
    expect(getFileChangeLabel('en-US', 'created')).toBe('Added');
    expect(getFileChangeLabel('en-US', 'deleted')).toBe('Deleted');
    expect(getFileChangeLabel('en-US', 'renamed')).toBe('Renamed');
    expect(getFileChangeLabel('en-US', 'modified')).toBe('Modified');
    expect(getRecommendationPriorityLabel('en-US', 'alta')).toBe('high');
    expect(getRecommendationPriorityLabel('en-US', 'media')).toBe('medium');
    expect(getRecommendationPriorityLabel('en-US', 'informativa')).toBe('info');
    expect(getDurationKindLabel('pt-BR', 'elapsed_active')).toBe(
      'em andamento',
    );
    expect(getDurationKindLabel('en-US', 'elapsed_active')).toBe('in progress');
    expect(getActorKindLabel('en-US', 'subagent')).toBe('Subagent');
    expect(getActorDisplayLabel('en-US', 'Usuário')).toBe('User');
    expect(getActorDisplayLabel('en-US', 'Agente principal')).toBe(
      'Main agent',
    );
    expect(getActorPhaseLabel('pt-BR', 'waiting')).toBe('aguardando');
    expect(getEdgeLabelLocale('en-US', 'delegação · 2')).toBe('delegation · 2');
    expect(getInvocationStatusLabel('en-US', 'completed')).toBe('completed');
    expect(getSessionStatusLabel('en-US', 'running')).toBe('running');
    expect(getEventFidelityLabel('pt-BR', 'inferred')).toBe('inferido');
    expect(getEventCategoryLabel('en-US', 'tool')).toBe('Tool');
    expect(getSkillCategoryLabelLocale('en-US', 'Sem categoria')).toBe(
      'Uncategorized',
    );
  });

  it('generates English AI prompts, model errors, and parser errors when locale is en-US', () => {
    const qPrompt = buildSkillQuestionnairePrompt({
      description: 'Review SQLite migrations',
      scope: 'project',
      projectName: 'AgentControl',
      locale: 'en-US',
    });
    expect(qPrompt.systemInstruction).toContain('English (en-US)');
    expect(qPrompt.userInput).toContain('Skill scope: Current project');

    const gPrompt = buildSkillGenerationPrompt({
      description: 'Review SQLite migrations',
      scope: 'global',
      answers: [{ questionId: 'q1', prompt: 'Scope?', answer: 'SQLite' }],
      locale: 'en-US',
    });
    expect(gPrompt.systemInstruction).toContain('English (en-US)');
    expect(gPrompt.userInput).toContain('Adaptive questionnaire answers:');

    const ePrompt = buildMarkdownEditPrompt({
      targetKind: 'memory',
      documentPath: 'architecture.md',
      currentMarkdown: '# Title\n',
      instruction: 'Add summary',
      locale: 'en-US',
    });
    expect(ePrompt.systemInstruction).toContain('Markdown editing assistant');
    expect(ePrompt.userInput).toContain('User instruction:');

    const invalidModel = normalizeOrRejectModelId(
      'google-gemini',
      'bad model',
      undefined,
      'en-US',
    );
    expect(invalidModel.ok).toBe(false);
    if (!invalidModel.ok) {
      expect(invalidModel.message).toContain('Invalid model ID');
    }

    expect(() => parseAdaptiveQuestionnaireOutput('', 'en-US')).toThrowError(
      /empty response/i,
    );
    expect(() =>
      parseGeneratedSkillOutput('{"markdown":""}', 'en-US'),
    ).toThrowError(/valid Markdown content/i);
    expect(() =>
      parseMarkdownEditOutput('{"updatedMarkdown":""}', 'en-US'),
    ).toThrowError(/updatedMarkdown/i);
  });

  it('generates English history recommendations and Markdown reports when locale is en-US', () => {
    expect(formatDurationKindLabel('observed_span', 'en-US')).toBe(
      'observed span',
    );
    const recs = buildOverviewRecommendations({
      matchingSessionCount: 0,
      failedSessions: 0,
      terminalFailureRate: null,
      observedLateSessions: 0,
      totalDiagnostics: 0,
      totalAgentFailures: 0,
      tools: [],
      isTruncated: false,
      locale: 'en-US',
    });
    expect(recs[0]?.title).toBe('No sessions in scope');

    const overviewMd = buildOverviewMarkdownReport(
      {
        projectId: 'p1',
        projectName: 'Demo',
        generatedAt: '2026-12-20T00:00:00.000Z',
        filter: { projectId: 'p1' },
        isTruncated: false,
        analyzedEventCount: 0,
        totalSessionsInProject: 0,
        matchingSessionCount: 0,
        completedSessions: 0,
        failedSessions: 0,
        runningSessions: 0,
        unknownSessions: 0,
        observedLateSessions: 0,
        terminalFailureRate: null,
        avgDurationMs: null,
        medianDurationMs: null,
        maxDurationMs: null,
        totalToolInvocations: 0,
        totalToolFailures: 0,
        totalAgentFailures: 0,
        totalDiagnostics: 0,
        unassignedEventCount: 0,
        unassignedFileChangeCount: 0,
        knownToolNames: [],
        tools: [],
        failures: [],
        sessions: [],
        improvementRecommendations: recs,
      },
      'en-US',
    );
    expect(overviewMd).toContain('# History & Metrics Report — Demo');
    expect(overviewMd).toContain('## Evidence-Based Improvement Plan');

    const compareMd = buildComparisonMarkdownReport(
      {
        projectId: 'p1',
        projectName: 'Demo',
        generatedAt: '2026-12-20T00:00:00.000Z',
        base: {
          session: {
            id: 's1',
            projectId: 'p1',
            harness: 'antigravity',
            status: 'completed',
            startedAt: '2026-12-20T00:00:00.000Z',
            endedAt: '2026-12-20T00:01:00.000Z',
            firstEventAt: '2026-12-20T00:00:00.000Z',
            lastEventAt: '2026-12-20T00:01:00.000Z',
            createdAt: '2026-12-20T00:00:00.000Z',
            updatedAt: '2026-12-20T00:01:00.000Z',
            eventCount: 2,
            observedLate: false,
          },
          durationMs: 60_000,
          durationKind: 'native',
          agentCount: 1,
          toolInvocationCount: 0,
          toolSucceededCount: 0,
          toolRunningCount: 0,
          toolFailedCount: 0,
          agentFailureCount: 0,
          sessionFailureCount: 0,
          diagnosticCount: 0,
          totalFailureSignals: 0,
          subagentCount: 0,
          delegationCount: 0,
          messageCount: 0,
          fileChangeCount: 0,
          distinctFilesTouched: [],
          toolsUsed: [],
          inferredEventCount: 0,
        },
        candidate: {
          session: {
            id: 's2',
            projectId: 'p1',
            harness: 'antigravity',
            status: 'completed',
            startedAt: '2026-12-20T00:02:00.000Z',
            endedAt: '2026-12-20T00:03:00.000Z',
            firstEventAt: '2026-12-20T00:02:00.000Z',
            lastEventAt: '2026-12-20T00:03:00.000Z',
            createdAt: '2026-12-20T00:02:00.000Z',
            updatedAt: '2026-12-20T00:03:00.000Z',
            eventCount: 3,
            observedLate: false,
          },
          durationMs: 60_000,
          durationKind: 'native',
          agentCount: 1,
          toolInvocationCount: 0,
          toolSucceededCount: 0,
          toolRunningCount: 0,
          toolFailedCount: 0,
          agentFailureCount: 0,
          sessionFailureCount: 0,
          diagnosticCount: 0,
          totalFailureSignals: 0,
          subagentCount: 0,
          delegationCount: 0,
          messageCount: 0,
          fileChangeCount: 0,
          distinctFilesTouched: [],
          toolsUsed: [],
          inferredEventCount: 0,
        },
        deltas: {
          durationDeltaMs: 0,
          eventCountDelta: 1,
          toolInvocationDelta: 0,
          toolFailureDelta: 0,
          agentFailureDelta: 0,
          subagentCountDelta: 0,
          delegationCountDelta: 0,
          messageCountDelta: 0,
          fileChangeDelta: 0,
        },
        toolComparisons: [],
        files: { shared: [], onlyBase: [], onlyCandidate: [] },
        caveats: [],
        recommendations: [
          {
            id: 'compare-no-regression',
            priority: 'informativa',
            title: 'No regression in B',
            evidence: 'Failures: 0',
            action: 'Keep B.',
          },
        ],
      },
      'en-US',
    );
    expect(compareMd).toContain('# Run Comparison — Demo');
    expect(compareMd).toContain('## Touched Files');
    expect(compareMd).toContain('### [INFO] No regression in B');
  });

  it('generates English onboarding prompts and session graph incompleteDataReasons', () => {
    const projectPrompt = buildProjectOnboardingPrompt({
      projectName: 'AgentControl',
      projectRootPath: '/repo',
      memoryRootPath: '/repo/.agent-control',
      memoryLocation: 'project',
      existingProjectDocs: [],
      existingMemoryFiles: [],
      locale: 'en-US',
    });
    expect(projectPrompt).toContain(
      '# Operational Memory Onboarding — AgentControl',
    );
    expect(projectPrompt).toContain('## Mandatory instructions');

    const globalPrompt = buildGlobalOnboardingPrompt({
      globalMemoryRootPath: '/global-memory',
      existingFiles: [],
      locale: 'en-US',
    });
    expect(globalPrompt).toContain(
      '# Global Developer Context — Agent Control',
    );
    expect(globalPrompt).toContain('## Recommended files');

    const graph = projectSessionGraph({
      projectId: 'p1',
      session: {
        id: 's1',
        projectId: 'p1',
        harness: 'antigravity',
        status: 'completed',
        startedAt: '2026-12-20T00:00:00.000Z',
        endedAt: '2026-12-20T00:01:00.000Z',
        firstEventAt: '2026-12-20T00:00:00.000Z',
        lastEventAt: '2026-12-20T00:01:00.000Z',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:01:00.000Z',
        eventCount: 1,
        observedLate: true,
      },
      sessionEvents: [],
      isTruncated: true,
      locale: 'en-US',
    });
    expect(graph.incompleteDataReasons).toContain(
      'Session observed late: initial events are missing.',
    );
    expect(graph.incompleteDataReasons).toContain('Limited to 5,000 events.');
  });
});
