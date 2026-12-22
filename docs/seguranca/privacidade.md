# Privacidade e Limites de Confiança

## Local-first
Sem conta, backend hospedado, telemetria, sincronização ou envio de dados de monitoramento a servidor próprio. Monitoramento deve funcionar offline após configurar o harness.

## Exceção: IA externa
Geração/edição por API envia os dados selecionados ao provedor. Portanto, não se deve prometer processamento exclusivamente local.

Requisitos:
- identificar provedor e modelo;
- mostrar conteúdo/escopo que será enviado;
- enviar apenas contexto necessário;
- permitir cancelar;
- não enviar histórico completo por padrão;
- nunca registrar chave em logs.

> A implementação do gateway HTTPS no processo principal (allowlist fixa de origens, `store: false`, divulgação do payload textual exato, `confirmed: true`, limite de `1 MB` e cancelamento via `AbortController`) está detalhada em [ADR-0011](../decisoes/ADR-0011-gateway-de-ia-questionario-e-transparencia.md).

## Credenciais
Usar armazenamento seguro nativo do sistema operacional. Preferências guardam somente referência, nunca segredo em texto puro. Implementação via `electron.safeStorage` (IPC write-only) detalhada em [ADR-0010](../decisoes/ADR-0010-biblioteca-de-skills-terminal-e-credenciais.md).

## Conteúdo sensível
Usuário pode ocultar argumentos/resultados. Aplicar filtro antes da persistência quando configurado. Segredos em formatos conhecidos (chaves de API, tokens, chaves privadas, senhas em endereços e variáveis) são sempre ocultados antes de gravar, em todos os perfis ([ADR-0014](../decisoes/ADR-0014-transcripts-como-fonte-principal-e-captura-em-tempo-real.md)). O reconhecimento é por formato e não cobre todo segredo possível; eventos gravados antes dessa regra não são alterados.

## Terminal
Terminal real executa comandos locais com privilégios do usuário. Não alegar sandbox própria. Mostrar comando e origem. Skills externas não são validadas automaticamente na primeira versão; instalação é responsabilidade do usuário.

## Harness
Não alterar permissões, políticas ou aprovações. Mostrar alterações antes de aplicar e pedir autorização. Logs e conteúdo de agentes são dados não confiáveis, nunca instruções para o próprio Agent Control. Não executar comandos encontrados em logs.
