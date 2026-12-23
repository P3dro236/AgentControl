<div align="center">
  <img src="build/icon.png" alt="Ícone do Agent Control" width="112" height="112" />
  <h1>Agent Control</h1>
  <p><strong>Veja o que seus agentes de programação estão fazendo.</strong></p>
  <p>
    Aplicativo desktop gratuito e de código aberto para acompanhar o Claude Code, o Codex e o Antigravity.<br />
    Tudo fica no seu computador.
  </p>
  <p>
    <a href="#instalar">Instalar</a> ·
    <a href="#primeiros-passos">Primeiros passos</a> ·
    <a href="#usar">Usar</a> ·
    <a href="#privacidade">Privacidade</a> ·
    <a href="#problemas-comuns">Problemas comuns</a> ·
    <a href="#contribuir">Contribuir</a>
  </p>
</div>

![Fluxograma de uma sessão do Claude Code com um agente principal e três subagentes](docs/assets/screenshots/graph-dark.png)

Quando um agente chama outros agentes, fica difícil saber quem fez o quê, qual comando falhou e quais arquivos mudaram. O Agent Control lê os registros que essas ferramentas já gravam e monta um mapa da sessão, enquanto ela acontece ou depois.

- **Fluxograma** de agentes e subagentes, com mensagens, ferramentas e erros.
- **Consumo** de tokens por agente, custo estimado e aviso de possíveis loops.
- **Arquivos alterados** e o diff de cada um.
- **Histórico** com duração, falhas e comparação entre sessões.
- **Memória e skills** em Markdown, para dar contexto aos agentes.

Interface em português e inglês, nos temas escuro e claro. As imagens deste README usam um projeto fictício.

## Ferramentas compatíveis

| Ferramenta | Como é lida | O que muda no seu projeto |
|---|---|---|
| Claude Code | Registros locais de sessão | Nada |
| Codex | Registros locais de sessão | Nada |
| Antigravity | Registros locais e hooks | Cria ou atualiza `.agents/hooks.json`, com prévia e autorização |

A leitura não gasta tokens. A única exceção é uma regra opcional do Antigravity, desligada por padrão.

## Instalar

Ainda não há um instalador pronto para baixar. Por enquanto, você gera o seu a partir do código, com três comandos.

**Você precisa de:** Windows 10 ou 11 de 64 bits, [Node.js](https://nodejs.org/) 22.15 ou mais recente e [Git](https://git-scm.com/).

1. Baixe o código e as dependências:

   ```bash
   git clone https://github.com/P3dro236/AgentControl.git
   cd AgentControl
   npm install
   ```

2. Gere o instalador:

   ```bash
   npm run dist:installer
   ```

3. Abra o arquivo `AgentControl-<versão>-setup.exe`, na pasta `release`. Ele instala só para o seu usuário e cria os atalhos.

O executável não tem assinatura digital, então o Windows pode mostrar um aviso do SmartScreen. Para continuar, escolha **Mais informações** e **Executar assim mesmo**.

<details>
<summary>Outras formas de executar</summary>

| Formato | Comando | Quando usar |
|---|---|---|
| ZIP | `npm run dist:zip` | Sem instalar. Extraia em uma pasta fixa e abra `Agent Control.exe` |
| Arquivo único | `npm run dist:portable` | Para levar em um pendrive. Demora mais para abrir, porque se extrai toda vez |
| Direto do código | `npm run dev` | Para experimentar ou desenvolver |

**Linux:** use `npm run dev`. Ainda não há pacote pronto, e o aplicativo foi menos testado nesse sistema.

</details>

**Atualizar:** feche o aplicativo, rode `git pull`, `npm install` e `npm run dist:installer`, e abra o novo instalador. Seus dados são mantidos, também ao desinstalar.

## Primeiros passos

1. **Adicione um projeto.** Em **Projetos**, clique em **Adicionar** e escolha a pasta em que você usa o agente.
2. **Ative a captura.** Abra **Opções** (`Ctrl+.`), entre em **Captura e Detalhamento** e selecione a ferramenta.
3. **Escolha o nível de detalhe:**

   | Perfil | O que guarda |
   |---|---|
   | **Essencial** | Agentes, ferramentas e arquivos, sem o texto das mensagens |
   | **Detalhado** | Também resumos das mensagens e do uso das ferramentas |
   | **Diagnóstico** | Também o conteúdo completo disponível nos registros |

   O padrão é o Essencial. Para ler as conversas no mapa, escolha **Detalhado**.
4. **Autorize.** Clique em **Revisar acesso** (no Antigravity, **Revisar alterações**), confira o que será lido ou alterado, marque a autorização e clique em **Autorizar e configurar**.
5. **Use o agente normalmente.** A sessão aparece na barra lateral em poucos segundos. As sessões recentes desse projeto também são importadas.

Repita os passos 2 a 4 para cada ferramenta que você usa. A autorização vale por projeto.

## Usar

### Acompanhar uma sessão

Selecione a sessão na barra lateral. Cada cartão é um agente, e as linhas mostram pedidos e respostas. Clique em um cartão para ver mensagens, ferramentas e arquivos.

![Subagente selecionado, com a resposta enviada ao agente principal](docs/assets/screenshots/agent-inspector.png)

Arraste o fundo para mover o mapa e use a roda do mouse para o zoom. O botão **Ao vivo** pausa e retoma a captura.

### Ver quanto cada agente gastou

Cada cartão mostra os tokens novos do agente e a parte dele no total. Clique em **Consumo**, na barra do fluxograma, para abrir o detalhe daquela sessão: agentes, passos que mais gastaram e possíveis loops, como o mesmo arquivo editado várias vezes com o mesmo erro. Clicar em um loop leva ao momento em que ele começou.

![Fluxograma com os tokens de cada agente e o painel de consumo com dois possíveis loops](docs/assets/screenshots/usage-loops.png)

A aba **Consumo** soma todas as sessões, por período e por projeto.

![Aba Consumo com o total de sete dias, um gráfico por dia e a divisão por ferramenta, modelo e projeto](docs/assets/screenshots/usage-total.png)

- **Tokens novos** são entrada, saída e cache gravado. O contexto relido do cache aparece à parte, porque cresce com o tamanho da conversa.
- **O custo é uma estimativa** e só aparece depois que você cadastra os preços de cada modelo em **Opções > Consumo e Loops**. Os preços das imagens são fictícios.
- Um loop é um palpite. Se houver avisos demais ou de menos, ajuste os limites no mesmo lugar.
- Se a ferramenta não registrou o consumo, a sessão mostra "sem dado".

### Conferir o que mudou

**Arquivos e Diffs** lista as alterações do projeto e compara cada arquivo com o último commit. A etiqueta `harness` indica que a mudança foi registrada pela própria ferramenta. O diff exige um repositório Git.

![Diff de um arquivo alterado por um agente](docs/assets/screenshots/files-diff.png)

### Comparar e exportar

**Histórico** reúne duração, falhas e uso de ferramentas. Ali você compara duas sessões, pesquisa eventos, exporta um relatório em Markdown ou um backup em JSON e exclui sessões.

![Histórico com duração, falhas e uso por ferramenta](docs/assets/screenshots/history-metrics.png)

### Dar contexto aos agentes

**Memória** guarda em Markdown o que um agente precisa saber sobre o projeto: objetivo, arquitetura, decisões e pendências.

1. Clique em **Onboarding** e crie a estrutura de pastas.
2. Copie o prompt e envie ao seu agente, que analisa o projeto e propõe o conteúdo.
3. Revise e edite os arquivos no aplicativo.

Os arquivos ficam em `.agent-control/`, dentro do projeto, ou em uma pasta central fora dele.

![Editor de memória com o contexto do projeto](docs/assets/screenshots/memory-editor.png)

### Criar skills

**Skills** organiza instruções reutilizáveis, por projeto ou para todos. Você pode escrever do zero, importar, instalar com `npx skills add` no terminal integrado ou usar **Criar com IA**: descreva o objetivo, responda de 3 a 10 perguntas e revise o resultado antes de salvar.

![Perguntas do assistente de criação de skills](docs/assets/screenshots/skills-ai-questions.png)

O terminal executa comandos reais com as permissões do seu usuário. Instale só skills em que você confia.

## Configurar a IA (opcional)

A captura e o histórico funcionam sem nenhuma chave. Ela só é necessária para criar skills e editar textos com IA.

1. Em **Opções**, abra **Credenciais (SO)** e salve a chave do Google Gemini, da OpenAI ou da Anthropic.
2. Em **Provedor de IA**, escolha o provedor, o modelo e a credencial, e salve.

Antes de cada envio, o aplicativo mostra o destino e o texto exato, e espera sua confirmação. O provedor pode cobrar pelo uso.

## Aparência e idioma

Em **Opções**, abra **Aparência e Geral** para trocar o tema, o idioma e o layout do fluxograma.

![Fluxograma no tema claro](docs/assets/screenshots/graph-light.png)

## Atalhos

| Atalho | Ação |
|---|---|
| `Ctrl+1` a `Ctrl+7` | Trocar de aba |
| `Ctrl+B` | Mostrar ou ocultar os projetos |
| `Ctrl+.` | Abrir as opções |
| `Ctrl+S` | Salvar o arquivo em edição |
| `Esc` | Fechar o painel |

## Privacidade

- Sem conta, telemetria ou servidor. A captura funciona sem internet.
- Os dados ficam em um banco local. No Windows, em `%APPDATA%\agent-control\data`.
- As chaves de IA são criptografadas pelo sistema operacional e não voltam a aparecer na tela.
- Chaves e senhas em formatos conhecidos são ocultadas antes de gravar. O reconhecimento não é infalível, então prefira o perfil Essencial em projetos sensíveis.

Mais em [Privacidade e limites de confiança](docs/security/privacy.md).

## Problemas comuns

**Nenhuma sessão aparece.** Confira se a pasta do projeto é a mesma em que o agente foi aberto, ou uma pasta acima dela, e se a ferramenta está ativa em **Captura e Detalhamento**. Depois clique em **Sincronizar agora**.

**A pasta do projeto mudou de lugar.** Use **Trocar pasta** no painel da integração. O histórico é mantido.

**As mensagens não têm texto.** O perfil está em Essencial. Mude para Detalhado. A mudança vale para as próximas mensagens.

**Uma sessão terminada continua em execução.** O Claude Code e o Codex não registram o fim da sessão. O aplicativo o deduz após 2 a 15 minutos sem atividade.

**O diff não está disponível.** O projeto precisa ser um repositório Git com pelo menos um commit, e o arquivo deve ser de texto e ter até 256 KB.

Não resolveu? Abra uma [issue](https://github.com/P3dro236/AgentControl/issues) com a versão do aplicativo, a ferramenta e os passos. Remova dados pessoais de imagens e registros.

## Contribuir

O projeto está aberto a código, testes, traduções e ideias. O desenvolvimento acontece na branch [`staging`](https://github.com/P3dro236/AgentControl/tree/staging), que mostra o que falta fazer e onde começar. Leia também o [guia de contribuição](CONTRIBUTING.md) e o [AGENTS.md](AGENTS.md), com o contexto para quem programa com IA.

O próximo grande passo é fazer ferramentas diferentes trabalharem juntas: uma planeja, outra implementa e outra revisa. Isso ainda é um [plano](docs/product/cross-harness-handoff.md), não um recurso pronto.

## Licença

[MIT](LICENSE)
