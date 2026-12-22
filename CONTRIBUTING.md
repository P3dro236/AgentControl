# Como contribuir

Correções, testes, documentação, traduções e recursos novos são bem-vindos. Para mudanças grandes ou de arquitetura, abra antes uma [issue](https://github.com/P3dro236/AgentControl/issues) para combinar a direção.

## Preparar o ambiente

Você precisa de Node.js 22.15 ou mais recente e Git. Não é necessário compilador C++ nem Rust.

```bash
git clone https://github.com/<seu-usuario>/AgentControl.git
cd AgentControl
git switch staging
npm install
npm run dev
```

O aplicativo aberto por `npm run dev` usa o perfil local do seu usuário. Para testar com um banco separado, defina `AGENT_CONTROL_DATA_DIR` com uma pasta vazia. Essa variável não separa a trava de instância única, então feche o aplicativo instalado antes.

Detalhes em [docs/operations/development-and-build.md](docs/operations/development-and-build.md).

## Onde mexer

A [README da `staging`](https://github.com/P3dro236/AgentControl/blob/staging/README.md) lista o que falta fazer, o que falta testar e os arquivos de entrada de cada frente. Quem usa um agente de IA pode começar por [AGENTS.md](AGENTS.md), que Codex e outros leem sozinhos e que o Claude Code recebe pelo `CLAUDE.md`.

## Fluxo

1. Faça um fork e crie a branch a partir de `staging`: `feat/...`, `fix/...`, `docs/...`, `test/...` ou `refactor/...`.
2. Faça commits pequenos em [Conventional Commits](https://www.conventionalcommits.org/pt-br/), como `fix(graph): keep the selection when switching layouts`. A mensagem é em inglês.
3. Valide:
   ```bash
   npm run lint
   npm run typecheck
   npm run test
   npm run build
   ```
4. Abra o pull request para `staging`. Diga o problema, a solução e como testar. Mudança visual pede imagem de antes e depois.

As regras de código e arquitetura estão em [AGENTS.md](AGENTS.md) e valem também para pessoas.

## Dados pessoais e segredos

O repositório é público, e transcripts de agentes costumam conter caminhos, trechos de código e chaves. Antes de enviar uma fixture, um log ou uma captura de tela, troque tudo por dados fictícios. Não envie bancos `.sqlite`, `.env` nem `.agents/hooks.json`.

Se encontrar uma falha de segurança, não publique os detalhes em uma issue. Abra uma issue sem detalhes pedindo contato.

## Publicar da `staging` para a `main`

Esta parte é para quem mantém o projeto.

A `main` apresenta o produto e a `staging` orienta quem desenvolve, por isso cada uma tem o próprio `README.md`. O pull request não sai direto da `staging`, porque levaria o README técnico junto:

```bash
git fetch origin
git switch -c release/<assunto> origin/staging
git merge --no-commit --no-ff origin/main
git checkout origin/main -- README.md
```

Se o merge indicar conflito em outro arquivo, resolva-o. Atualize o README do produto se algo visível mudou, faça o commit e abra o pull request para `main`. Use merge commit, sem squash, para que as duas branches continuem com história em comum.
