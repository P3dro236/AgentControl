# Integração Antigravity

Antigravity é a primeira integração. Este documento define intenção e critérios; não afirma a existência de API pública ou formato específico de log. Isso será verificado na prova técnica.

## Estratégia
1. Detectar instalação/projetos quando possível.
2. Inspecionar capacidades disponíveis.
3. Preparar configuração no harness para gerar log estruturado.
4. Mostrar arquivos/configurações que serão alterados.
5. Solicitar autorização.
6. Ler log local incrementalmente.
7. Normalizar eventos.
8. Manter captura após fechar UI, se o mecanismo local permitir.

## Eventos desejados
Sessões, agentes/subagentes, delegações, mensagens enviadas/recebidas, ferramentas e resultados, fases, comandos e arquivos modificados. Capturar somente campos realmente disponíveis.

## Perfis de detalhe
- **Essencial:** status, agentes, ferramentas e arquivos.
- **Detalhado:** mensagens e resumos de entradas/saídas, quando disponíveis.
- **Diagnóstico:** granularidade maior de eventos/metadados; pode aumentar tokens se o harness precisar gerar registros adicionais.

Validar nomes e efeitos dos perfis no Antigravity real. Não prometer campos indisponíveis.

## Sessões em andamento
Desejável quando houver fonte confiável. Se o início não puder ser reconstruído, marcar como observada tardiamente.

## Aceitação
- Captura sessão real.
- Distingue agentes/subagentes quando IDs existirem.
- Mostra ida e resposta.
- Associa ferramenta ao agente quando houver vínculo explícito.
- Persiste após fechar/reabrir.
- Retoma leitura após reinício.
- Expõe campos indisponíveis com clareza.
