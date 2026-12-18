# Skills e Editor

## Categorias
Architecture, Backend, Frontend, UI/UX, Design, Testing & QA, DevOps, Security, Documentation e Workflow. Se não encaixar, IA pode sugerir categoria própria. Estrutura: categoria/pasta-da-skill/SKILL.md.

## Escopos
- Global.
- Projeto específico.
Na criação, usuário escolhe escopo. Biblioteca permite mover skill global para projeto ou projeto para global. Explicar se a operação copia ou move; nunca perder dados silenciosamente.

## Criação por IA
Descrição livre → questionário adaptativo de 3 a 10 perguntas → classificação → geração Markdown → preview/edição → confirmação → gravação. Questionário somente na criação. Edição recebe instrução direta e propõe diff.

## Editor
Inspirado no VS Code: árvore à esquerda, abas, editor central, preview visual por padrão, modo Raw no menu de três pontos, salvar e desfazer/refazer. Modo visual não deve mostrar marcadores Markdown. Copiar sempre copia Markdown bruto.

## Terminal
Terminal real para instalação/gerenciamento, incluindo `npx skills add`. Usuário pode usar qualquer fonte/repositório. Mostrar comando completo; execução é local e responsabilidade do usuário.

## Operações
Criar, editar, duplicar, excluir, importar, exportar, mover entre escopos e instalar por comando.

## Conflitos
Detectar colisão de nome/caminho e sinalizar duplicidade provável. Não prometer resolução semântica perfeita. Nunca sobrescrever silenciosamente.

> Decisões técnicas de caminhos (`<dataDir>/skills/global/` e `<project.rootPath>/.agents/skills/`), compatibilidade com `npx skills add`, terminal real e Credential Store estão registradas em [ADR-0010](../decisoes/ADR-0010-biblioteca-de-skills-terminal-e-credenciais.md). Decisões do gateway de IA, questionário adaptativo de 3–10 perguntas e edição assistida por diff (para skills e documentos de memória) estão registradas em [ADR-0011](../decisoes/ADR-0011-gateway-de-ia-questionario-e-transparencia.md).
