# Estratégia de Adaptadores

Cada harness tem eventos, formatos, comandos e capacidades próprios. O core não pode depender de formato específico.

## Responsabilidades
- Detectar instalação/configuração quando confiável.
- Apresentar capacidades reais.
- Solicitar autorização antes de alterar arquivos do harness.
- Configurar/orientar logs estruturados.
- Ler fontes locais documentadas.
- Normalizar eventos.
- Expor diagnóstico, versão e limitações.
- Retomar leitura após reinício.
- Detectar sessões em andamento quando suportado.

## Contrato conceitual
```ts
interface HarnessAdapter {
  id: string;
  displayName: string;
  detect(): Promise<DetectionResult>;
  inspectCapabilities(): Promise<AdapterCapabilities>;
  configure(options: AdapterConfiguration): Promise<ConfigurationResult>;
  readEvents(cursor?: string): AsyncIterable<CanonicalEvent>;
  getDiagnostics(): Promise<AdapterDiagnostics>;
  uninstall?(): Promise<void>;
}
```

## Capacidades declaradas
Sessões, agentes/subagentes, delegação, mensagens, ferramentas, fases, comandos, arquivos, sessão em andamento e retomada de cursor. Se ausente, indicar indisponível; nunca simular.

## Logs estruturados
Formato documentado, versionado, incremental e recuperável. O usuário escolhe verbosidade. Nível mais detalhado pode exigir mais tokens do harness; explicar isso antes de configurar.

## Instalação
Mostrar alterações, fazer backup quando aplicável, pedir autorização e oferecer diagnóstico/remoção. Não alterar políticas, permissões ou aprovações do harness.

## Fidelidade
Preservar origem e classificar eventos como nativos, derivados ou inferidos. Não capturar conversas completas por padrão; capturar apenas eventos necessários.
