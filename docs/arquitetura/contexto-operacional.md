# Contexto Operacional em Markdown

## Objetivo
Memória persistente e legível para humanos/agentes: arquitetura, decisões, estado, tarefas, descobertas e pendências. Não armazenar conversas completas.

## Localização escolhida pelo usuário
1. Dentro do projeto, em `.agent-control/`, para versionar junto ao código.
2. Pasta central do Agent Control, fora do repositório.

## Estrutura inicial
```text
.agent-control/
  README.md
  PROJECT_CONTEXT.md
  ARCHITECTURE.md
  CURRENT_STATE.md
  DECISIONS.md
  TODO.md
  design/
    DESIGN_SYSTEM.md
    UI_UX.md
  logs/
    activity.md
```
Arquivos de design só são necessários quando aplicáveis.

## Onboarding
1. Usuário seleciona projeto.
2. Agent Control cria pastas, não inventa conteúdo.
3. App mostra o caminho absoluto e gera prompt com esse caminho.
4. Usuário envia prompt ao harness.
5. Harness inspeciona código e documentação existentes.
6. Harness propõe o que criar/alterar e pede confirmação.
7. Harness cria/atualiza Markdown.
8. Agent Control verifica presença dos arquivos mínimos e encerra onboarding.

## Instruções ao harness
- Ler código, configurações e documentação existente.
- Não sobrescrever informação válida sem comparar.
- Separar fatos, decisões explícitas, hipóteses e dúvidas.
- Não inventar tecnologias, requisitos ou comportamento.
- Consultar os documentos antes de tarefas futuras.
- Atualizar CURRENT_STATE, TODO e DECISIONS após mudanças relevantes.
- Manter arquivos concisos e úteis.

## Atualização
Responsabilidade do agente/harness. Agent Control fornece estrutura, prompt, editor e verificações; não escreve conhecimento do projeto por conta própria.

## Editor e IA
Editor visual por padrão; Raw pelo menu de três pontos. Copiar sempre retorna Markdown bruto. Edição assistida recebe instrução, lê somente o contexto selecionado e mostra diff/preview antes de salvar.

## Consistência
Diagnosticar caminhos inexistentes, comandos divergentes, dependências/tecnologias desatualizadas e documentação aparentemente incompatível com o código. Não corrigir automaticamente sem aprovação.
