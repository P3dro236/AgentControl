# Abertura do Agent Control no Windows — auditoria da Fase 0

20/12/2026 · base `58b593a` · versão 0.1.0 x64. A auditoria original está preservada abaixo. As seções Fase 1 e Fase 2 registram a implementação aprovada e o reteste.

## Decisão recomendada

Priorizar uma distribuição em ZIP com a pasta completa, extraída uma única vez. Manter o EXE portátil atual para quem precisa de arquivo único. Um instalador por usuário é outra opção, caso se deseje gerenciar atalhos e desinstalação.

**A ausência de instalação, isoladamente, não explica a demora.** Duas variantes sem instalação, com o mesmo código, tiveram resultados muito diferentes. Nas três reaberturas, o portable levou em média **21,364 s** até responder a Opções. A pasta já extraída levou **0,584 s**. Em média, **19,863 s** do portable decorreram até detectar o processo Electron, cerca de **93%** do total. Esse intervalo inclui preparação, extração, cópia e espera pela criação do processo. Não é uma medição exclusiva de descompressão.

O comparativo é entre artefatos existentes, sem instalação real nem mudança no código. Não representa ganho entregue, nem previsão para outra máquina. A mediana quente foi 19,628 s no portable e 0,565 s na pasta. A amostra pequena e a variação impedem extrapolar percentis de cauda.

## Ambiente e método

- Windows 11 Pro build 26300, Ryzen 9 3900X (24 processadores lógicos), aproximadamente 32 GiB de RAM, cerca de 15,7 GiB disponíveis na consulta. C: em SSD CT1000P1SSD8, inclusive TEMP. Defender em modo Normal com proteção em tempo real ativa. Sessão interativa, carga de fundo sem controle. Último boot às 21h27. Série das 22h42 às 22h44, hora local.
- Raiz do projeto. Artefatos existentes de 20/12, sem rebuild. `release/AgentControl-0.1.0-portable.exe` de 110.763.904 bytes, SHA-256 `d669941df3aaf0b16c5204a06a595c10f4baceb2f5d98fa808c6fc490ac85eeb`. Controle `release/win-unpacked/Agent Control.exe` de 250.922.496 bytes em pasta de 73 arquivos e 376.942.945 bytes.
- Na última abertura de cada série, o SHA-256 de `resources/app.asar` foi `fc9f6d89f505d69cf5585768db1a61ec7bd0708cd885ab26c0604f2bfc6f3fb7`. Main, preload e JS do renderer do ASAR conferiram byte a byte com o `out/` local. Electron local 45.8.2. Não foi verificado cada binário nativo das duas distribuições.
- Python 3.15.2, psutil 7.2.2 e websocket-client 1.9.0 já disponíveis. Comando efetivo por execução no apêndice. Sem instância prévia. Perfil e banco vazios separados por variante em TEMP, reutilizados nas três reaberturas. Sem tocar no banco pessoal. Encerramento com WM_CLOSE, espera pela saída do launcher e pausa de 3 s. Perfis de medição mantidos em TEMP por restrição de exclusão. O NSIS gerencia a própria limpeza.
- **Cold de perfil** significa primeira abertura em perfil novo. Cache físico frio não confirmado. Sem reboot, limpeza de cache ou desativação de proteção. A pasta foi medida depois do portable. Houve leituras de diagnóstico dos artefatos durante a série. Cache compartilhado, atividade da máquina e ordem fixa podem afetar os resultados. **Warm** significa novo processo no mesmo perfil. A execução inicial fica fora da média warm.
- T0 em `perf_counter` imediatamente antes de Popen. Todas as colunas são tempos acumulados desde T0, em ms. Electron é a primeira detecção do filho pelo nome ou do próprio processo no controle. Janela é o primeiro HWND do PID com classe Chrome_WidgetWin_1, visível e não minimizado. OK exige página local visível, botão de Opções e indicador de saúde positivo. Interação exige clique via protocolo DevTools no centro do botão e diálogo com geometria após dois requestAnimationFrame.
- Sondagem com pausa nominal de 10 ms, mais custo de enumeração, agendamento e comunicação. Valores são tempos de detecção, a casa decimal serve para reprodução dos cálculos. A instrumentação local pode alterar o tempo. Não há confirmação óptica dos pixels, medição de foco físico ou marco confiável de first paint (lista vazia em 7 de 8 leituras). O teste confirma interação do shell, sem garantir carregamento de grafo ou histórico pessoal.

## Baseline real

| Variante | Execução | Electron | Janela | OK | Interação |
|---|---|---:|---:|---:|---:|
| Portable | Cold de perfil | 13418,5 | 13668,0 | 14150,2 | 14473,7 |
| Portable | Warm 1 | 13733,4 | 14049,3 | 14457,1 | 14668,5 |
| Portable | Warm 2 | 28707,6 | 29191,8 | 29480,8 | 29795,8 |
| Portable | Warm 3 | 17146,5 | 17382,6 | 19541,8 | 19628,4 |
| Portable | **Média warm** | **19862,5** | **20207,9** | **21159,9** | **21364,2** |
| Pasta | Cold de perfil | 552,3 | 1274,8 | 2404,0 | 2533,6 |
| Pasta | Warm 1 | 12,4 | 183,2 | 365,5 | 557,0 |
| Pasta | Warm 2 | 11,3 | 181,8 | 362,3 | 630,1 |
| Pasta | Warm 3 | 12,4 | 182,3 | 365,9 | 565,0 |
| Pasta | **Média warm** | **12,0** | **182,4** | **364,6** | **584,0** |

A pior reabertura já acumulava 28,708 s ao detectar Electron. Foi mantida na média. Depois de detectar Electron, a média até interação foi 1,502 s no portable e 0,572 s na pasta. Não se pode atribuir toda essa diferença ao JavaScript.

### Diagnóstico adicional do launcher, excluído da média

Nas quatro execuções do portable, quatro caminhos temporários distintos sob `%TEMP%/ns*.tmp/app`. Na detecção do filho, o launcher registrou **864.853.035 bytes escritos** em cada execução e 598.134.488 a 598.284.705 bytes lidos (contadores de I/O do processo, sem equivalência direta com tráfego físico do SSD).

Quinta abertura em novo perfil às 22h44m17, com a mesma sonda e amostragem adicional a cada aproximadamente 500 ms. Foram observados novos diretórios NSIS, entradas imediatas, CPU de usuário + kernel e escrita acumulada do launcher.

| Tempo ms | CPU s | Escrita MB decimais | Observação |
|---:|---:|---:|---|
| 519 | 0,39 | 118 | app-64.7z de 110.418.281 bytes, 3 entradas em 7z-out, app vazio |
| 7691 | 6,62 | 481 | 15 entradas em 7z-out, app vazio |
| 8195 | 6,80 | 488 | 18 entradas em 7z-out, 1 em app |
| 8701 | 6,89 | 739 | 1 em app |
| 12273 | 7,45 | 865 | 18 em ambos |
| 18395 | 7,48 | 865 | Mesmas contagens |
| 18532,6 | — | 865 | Filho detectado, janela em 18817,4 ms, OK em 19089,2 ms e interação em 19737,9 ms |

Há trabalho intenso de CPU durante a extração e depois crescimento da escrita durante a cópia. Entre a primeira amostra com volume final e a detecção do filho passaram 6,26 s. O intervalo inclui possíveis esperas de I/O, verificações do sistema e criação do processo. Não há rastreamento de pilhas para dividi-lo nem evidência de que tenha a mesma duração nas demais rodadas.

## Caminho efetivo e inventário

Quatro revisões paralelas somente leitura cobriram empacotamento, processo principal, serviços/persistência e renderer. As referências abaixo são relativas à raiz. A prioridade considera o impacto potencial no cenário indicado. Apenas os tempos das tabelas foram medidos.

### Certeza com prova concreta

**A1 · Alto · Extração e cópia recorrentes · depende do formato de distribuição.** `package.json:8,14–15`, `electron-builder.yml:5–13,19–31`. O build Electron Vite gera out, electron-builder empacota ASAR e produz portable NSIS x64. Em `node_modules/app-builder-lib/` 26.18.0, `out/targets/nsis/NsisTarget.js:309–323,350–354`, `templates/nsis/portable.nsi:33–39,73,86–90` e `templates/nsis/include/extractAppPackage.nsh:73,80–109`, a sequência é materializar o 7z, extrair em 7z-out, copiar para app, executar com ExecWait e remover ao sair. Confirmado pelos diretórios, I/O e tempos acima. Oferecer pasta extraída uma vez ou instalador mantendo o portable. Riscos de distribuição parcial, atualização, atalhos, permissões e identidade do perfil. Preservar fuses, ASAR e isolamento por execução. Um diretório temporário fixo continua sujeito a remoção antes do lock.

**A2 · Baixo · Espera sem feedback · depende do launcher.** `electron-builder.yml:25–31` e `templates/nsis/portable.nsi:10–25,81–86`. Sem splash configurado, a janela do aplicativo só surge depois do preparo. No primeiro teste apareceu em 13,668 s. Se o EXE único permanecer, avaliar indicação de progresso separada. Risco de acrescentar trabalho e confundir sinalização com prontidão. Não contabilizar splash como abertura.

### Certeza com ressalvas

**B1 · Alto em perfis grandes · observadores · independente da instalação.** `src/main/index.ts:184–189`, `src/main/bootstrap.ts:184–191`, `src/main/watcher-coordinator.ts:24–53`, `src/infrastructure/filesystem/file-observer.ts:31–33,118–138,248–298` e `hash.ts:12–18` na mesma pasta. Após abrir a janela, setImmediate agenda observação dos projetos antes de haver garantia de interação. A varredura síncrona de até 15 mil arquivos e até 500 tentativas de hash por projeto pode disputar o processo principal com IPC. Zero projetos na série, portanto sem contribuição demonstrada aqui. Medir com projetos sintéticos e, se necessário, dividir em lotes com reconciliação. Riscos de perder, repetir ou reordenar eventos.

**B2 · Médio · bootstrap e SQLite · independente.** `src/main/index.ts:9–22,86–104,184,192–211`, `src/main/bootstrap.ts:82–105`, `src/infrastructure/persistence/sqlite-database.ts:6,20–38,67` e `migration-runner.ts:135,169–171` na mesma pasta. Imports, lock, whenReady, abertura síncrona, WAL, migrações em transação, tema e IPC precedem a janela. O limite de espera de 5 s sob contenção não comprova uma pausa de 5 s. Medir fases internas antes de adiar trabalho opcional. Riscos de disponibilizar banco incompleto, tema incorreto ou IPC prematuro.

**B3 · Médio · montagem do renderer · independente.** `src/main/window.ts:121–134,187–191`, `src/preload/index.ts:53–81,187`, `src/app/index.html:9–10`, `src/app/main.tsx:1–28`, `src/modules/monitoring/MonitoringStage.tsx:28–37,394–436`. A janela aparece antes de loadFile terminar. Preload expõe IPC, React lê tema e idioma e monta a raiz. Painéis secundários entram por imports estáticos. ASAR com um JS de renderer de 1.189.199 bytes, main de 561.114 e preload de 9.108. Tamanho não mede parse. Perfilar avaliação e montagem antes de carregar abas sob demanda. Riscos de atraso no primeiro acesso, falhas de chunks e perda de estado.

**B4 · Médio · dados iniciais · independente.** `src/app/App.tsx:354–384,413–541,926–990`, `src/core/use-cases/query-events.ts:438–513`, `src/infrastructure/persistence/sqlite-event-repository.ts:113,275`. Status, layout, tema, idioma e projetos partem após montagem. A seleção inicia sessões, até 100 eventos e depois grafo. Metadados por sessão com múltiplos prompts podem ampliar a espera por dados. Medir consultas e tempo até grafo com histórico sintético. Só então avaliar lotes. Riscos de alterar seleção, isolamento dos turnos e ordenação.

### Não tenho certeza

**C1 · Alto potencial · espera do sistema na abertura do executável · sensível ao empacotamento.** Ver amostras 12273–18532,6 ms. O launcher praticamente não acumulou CPU enquanto aguardava. Defender ativo não identifica o responsável. Sem ETW, rastreio de filtros, latência física ou logs correlacionados, não há como separar criação do processo, disco, antivírus e outras esperas. Capturar numa rodada diagnóstica aprovada eventos de processo, File I/O, Disk I/O, CPU e eventos de proteção correlacionados por PID e caminho. Preferir caminho persistente se confirmado. Risco de coleta de caminhos privados e perturbação da medição. Não desativar proteção nem criar exclusões.

**C2 · Baixo · rede ou timeout externo · independente.** `src/adapters/ai/http-ai-gateway.ts:546–550` configura fetch e `src/app/useLiveCaptureSync.ts:5,119–151,200–203` agenda polling após 4 s sob condições de integração e visibilidade. Sem espera externa obrigatória identificada para o shell. Não houve captura de rede nem projetos integrados. Correlacionar requisições com IPC em cenário integrado antes de adiar chamadas. Risco de indicadores desatualizados. Não alterar timeouts sem evidência.

## Fase 1 proposta, bloqueada até aprovação

1. **Distribuição primeiro (A1).** Um desenvolvedor fica com `electron-builder.yml`, `package.json` e documentação de distribuição. Gerar ZIP da pasta completa, preservar portable e verificar execução após extrair em caminho com espaços. Instalador por usuário somente se escolhido. Se arquivo único for indispensável, testar separadamente variantes de compressão e medir custo de tamanho versus CPU. Não prometer eliminar a cópia.
2. **Diagnóstico independente (C1).** Em paralelo, sem editar fontes, registrar traço restrito ao lançamento se autorizado. Separar sessão instrumentada da série comparável. Não otimizar o banco ou React para tentar corrigir tempo anterior ao Electron.
3. **Somente se o custo residual justificar e houver aprovação.** Dividir proprietários entre main/bootstrap e persistência (B2), coordenador e observador de arquivos (B1), consultas de histórico (B4), renderer e App.tsx (B3 e medição visual de B4). Um único responsável por cada arquivo compartilhado. Primeiro caracterizar abertura com e sem projetos, migrações, eventos durante varredura, idioma, tema, seleção e primeira visita às abas. A2 e C2 ficam condicionais.
4. **Gate de entrega.** Executar testes, Biome sem escrita, typecheck, build e empacotamento real. Validar primeira abertura, reabertura, segunda instância, perfil existente em cópia autorizada, permissões e encerramento. Auditor sênior independente em leitura revisa diff e evidências. Corrigir, revalidar e submeter novamente qualquer crítico ou alto antes da Fase 2.

## Fase 2 proposta, sem execução nesta etapa

Repetir o apêndice na mesma máquina, com novos artefatos identificados por hash, mantendo ordem, proteção, sessão, perfis novos separados, 1 cold de perfil e 3 warm por variante. Mesmas sondas, pausa, critérios e limites. Confirmar ausência de instância antes de começar. Anotar desvios e falhas sem substituir silenciosamente amostras. Repetir também a quinta rodada diagnóstica em perfil separado, fora das médias. Se necessário medir cache realmente frio, criar série adicional antes e depois sob reinicialização controlada.

Comparar portable com portable e pasta com pasta. Para o ZIP, testar adicionalmente o conteúdo extraído e reportar custo de extração única separado. Para instalador, separar instalação e lançamento. Não comparar formatos distintos como ganho de código. Publicar por marco e regime o valor anterior, o novo, diferença em ms (depois menos antes) e variação percentual (100 × diferença / antes), média, mediana e extremos warm. Relatar regressões e investigar variação antes de concluir. Ampliar ambas as séries se houver sobreposição relevante.

## Apêndice — sonda da série principal

Comando PowerShell na raiz, enviado em memória. Usar só em sessão local controlada, perfil descartável e porta de depuração efêmera em loopback. O perfil de medição fica fora do repositório. A sonda fecha a janela que abriu. Em erro, conferir encerramento antes de repetir.

```powershell
@'
import time,os,ctypes as c,subprocess as sp,psutil,json,websocket,socket,http.client,tempfile,datetime,hashlib
from pathlib import Path
u=c.windll.user32
@c.WINFUNCTYPE(c.c_bool,c.c_void_p,c.c_void_p)
def enum(h,l):
 global win
 pid=c.c_ulong()
 u.GetWindowThreadProcessId(h,c.byref(pid))
 if pid.value==epid and u.IsWindowVisible(h) and not u.IsIconic(h):
  s=c.create_unicode_buffer(256);u.GetClassNameW(h,s,256)
  if s.value.startswith('Chrome_WidgetWin_1'):
   win=h
 return True
def mark():return round((time.perf_counter()-t)*1000,1)
def rpc(method,**params):
 ws.send(json.dumps(dict(id=1,method=method,params=params)))
 while True:
  a=json.loads(ws.recv())
  if a.get('id')==1:return a['result']
def ev(expr):
 return rpc('Runtime.evaluate',expression=expr,returnByValue=True,awaitPromise=True)['result'].get('value')
root=Path(tempfile.mkdtemp(prefix='AC-startup-'))
print(root)
for mode in ['portable','unpacked']:
 profile=root/mode
 exe=Path('release/AgentControl-0.1.0-portable.exe' if mode=='portable' else 'release/win-unpacked/Agent Control.exe').resolve()
 for n in range(4):
  with socket.socket() as sk:
   sk.bind(('127.0.0.1',0));port=sk.getsockname()[1]
  env=dict(os.environ,AGENT_CONTROL_DATA_DIR=str(profile/'data'))
  args=[str(exe),'--user-data-dir='+str(profile),'--remote-debugging-port='+str(port),'--remote-debugging-address=127.0.0.1']
  print(mode,n,datetime.datetime.now().isoformat())
  win=epid=visible=ws=None
  t=time.perf_counter()
  p=sp.Popen(args,env=env,stdout=sp.DEVNULL,stderr=sp.DEVNULL)
  pr=psutil.Process(p.pid)
  while mark()<45000:
   if not epid:
    children=[pr] if mode=='unpacked' else [i for i in pr.children() if i.name().lower()=='agent control.exe']
    if children:
     el=children[0];epid=el.pid;print('electron',mark(),el.exe(), 'launcherIO',pr.io_counters())
   if epid and not visible:
    u.EnumWindows(enum,0)
    if win:visible=mark();print('visible',visible)
   if visible and not ws:
    try:
     co=http.client.HTTPConnection('127.0.0.1',port,timeout=.4);co.request('GET','/json/list');pages=json.loads(co.getresponse().read());co.close()
     page=next((v for v in pages if v['type']=='page' and v['url'].startswith('file:')),None)
     if page:ws=websocket.create_connection(page['webSocketDebuggerUrl'],suppress_origin=True,timeout=4)
    except OSError:pass
   if ws:
    pos=ev("(()=>{let b=document.querySelector('.options-corner-btn'),s=document.querySelector('.status-bar-item--ok');if(!b||!s||document.hidden)return null;let r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    if pos:
     print('ok',mark())
     for event in ['mousePressed','mouseReleased']:rpc('Input.dispatchMouseEvent',type=event,x=pos[0],y=pos[1],button='left',clickCount=1)
     result=ev("new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(()=>res(!!document.querySelector('[role=dialog]')?.getClientRects().length))))")
     print('interaction',mark(),result,ev("performance.getEntriesByType('paint').map(a=>[a.name,a.startTime])"))
     if n==3:
      asar=Path(el.exe()).parent/'resources/app.asar';print('asar',hashlib.sha256(asar.read_bytes()).hexdigest(),ev("Array.from(document.scripts,s=>s.src.split('/').pop())"))
     break
   if p.poll()!=None:raise Exception('exited')
   time.sleep(.01)
  else:
   if ws: print(ev("Array.from(document.querySelectorAll('button'),b=>b.className).slice(-8)"))
   print('timeout')
  if ws:ws.close()
  if win:u.PostMessageW(win,16,0,0)
  p.wait(timeout=20)
  if not ws or not pos or not result:raise Exception('incomplete')
  time.sleep(3)
'@ | python -u -
```

## Fase 1 — Distribuição para Windows x64

A aprovação incluiu os três formatos. A configuração usa os alvos nativos [Windows](https://www.electron.build/v26/docs/win/) e [NSIS](https://www.electron.build/v26/docs/nsis/) do electron-builder. `npm run dist` gera todos em `release/`. Os scripts `dist:installer`, `dist:zip` e `dist:portable` geram versões separadas e a configuração desativa uploads.

| Artefato | Bytes | SHA-256 |
|---|---:|---|
| `AgentControl-0.1.0-setup.exe` | 121.709.665 | `ba11bc772cc564bcb59488d9e0064e4f13b0831a7913cb4823639b3fc3abc0b2` |
| `AgentControl-0.1.0-portable.zip` | 153.836.316 | `da1efe1f53b35c6cc8dd5b17c6e62ead48ecba46f6454e32649ad113553bba70` |
| `AgentControl-0.1.0-portable.exe` | 110.765.614 | `072ed3c34da39d856d95f89e5dbf60fc0508e62019fdee90dc52be3bc07bf1fa` |

O instalador usa o escopo do usuário, cria atalhos no menu Iniciar e na área de trabalho e preserva o perfil na desinstalação padrão. O ZIP contém a pasta completa. O EXE portable mantém a extração isolada por execução. Todos usam o mesmo `app.asar` da Fase 0. O executável da pasta apresentou `OnlyLoadAppFromAsar` ativado e `RunAsNode`, `EnableNodeOptionsEnvironmentVariable` e `EnableNodeCliInspectArguments` desativados. O build local saiu sem assinatura Authenticode.

### Validação e revisão independente

- Biome, verificação de tipos, `git diff --check`, build do Electron e **260 testes em 38 suítes** passaram.
- O primeiro empacotamento integrado terminou com ZIP, instalador e portable. Duas repetições a partir dos scripts finais falharam no Windows com `EBUSY` durante a edição dos recursos de `Agent Control.exe` pelo electron-builder. O build inicial usou o nome final do ZIP escrito literalmente e a chamada prévia à inclusão de `--publish never`. Os binários retestados são desse build concluído. Após os retries, a pasta de controle foi recuperada do ZIP e todos os arquivos listados no ZIP foram comparados byte a byte com os respectivos arquivos da pasta.
- Code Review independente em modo somente leitura **aprovado**. Zero achados críticos, altos, médios ou baixos.
- O ZIP abriu após extração completa em caminho com espaços. O instalador silencioso concluiu em pasta temporária com espaços, exit 0, registro em HKCU e ambos os atalhos presentes. O desinstalador removeu o executável, os atalhos e o registro, exit 0. O banco isolado de teste continuou no disco. A validação de perfil usou uma cópia do perfil sintético da Fase 0 com a preferência `en-US`, carregada pelo instalado.
- Uma segunda chamada do portable com o mesmo perfil saiu com código 0 e a primeira janela continuou respondendo. A verificação foi feita após o marco Interação da rodada diagnóstica, fora do baseline.

## Fase 2 — Reteste no mesmo Windows

Série de 20/12/2026, das 22h57 às 22h59, no mesmo Windows, SSD, sessão e boot. Defender em modo Normal com proteção em tempo real ativa. Usou a sonda do apêndice sem alterações para o par EXE portable e pasta, na mesma ordem e caminhos. Para ZIP e instalador, mudou somente a lista de variantes, o executável e sua detecção como processo direto. Cada variante teve um perfil novo e três reaberturas. As verificações de integridade e os builds anteriores podem ter aquecido o cache. A versão de websocket-client observada foi 1.9.2.

O comando `Expand-Archive` extraiu o ZIP para a pasta de teste em **1.996,6 ms**. O instalador silencioso `/S /D=<pasta de teste>` levou **8.410,5 ms** até retornar. São amostras únicas de preparação, externas aos tempos de abertura.

| Variante | Execução | Electron ms | Janela ms | OK ms | Interação ms |
|---|---|---:|---:|---:|---:|
| Portable EXE | Cold de perfil | 8.054,7 | 8.302,7 | 8.586,3 | 8.974,1 |
| Portable EXE | Warm 1 | 7.880,1 | 8.118,3 | 8.407,5 | 8.856,1 |
| Portable EXE | Warm 2 | 8.019,4 | 8.268,7 | 8.550,2 | 8.927,3 |
| Portable EXE | Warm 3 | 8.114,2 | 8.364,1 | 8.660,4 | 9.028,7 |
| Pasta do build | Cold de perfil | 81,3 | 387,9 | 633,4 | 802,9 |
| Pasta do build | Warm 1 | 11,9 | 193,2 | 362,3 | 558,4 |
| Pasta do build | Warm 2 | 11,5 | 194,8 | 380,9 | 572,9 |
| Pasta do build | Warm 3 | 12,1 | 181,8 | 365,3 | 550,3 |
| ZIP extraído | Cold de perfil | 248,1 | 509,5 | 794,0 | 1.116,4 |
| ZIP extraído | Warm 1 | 12,8 | 195,9 | 380,3 | 622,2 |
| ZIP extraído | Warm 2 | 12,4 | 194,3 | 377,1 | 576,1 |
| ZIP extraído | Warm 3 | 11,6 | 182,7 | 354,8 | 548,9 |
| Instalado | Cold de perfil | 52,5 | 289,9 | 559,2 | 894,9 |
| Instalado | Warm 1 | 11,9 | 193,0 | 368,2 | 633,0 |
| Instalado | Warm 2 | 11,6 | 181,8 | 355,8 | 545,2 |
| Instalado | Warm 3 | 12,3 | 194,1 | 355,7 | 553,1 |

### Comparação antes e depois pelo mesmo formato

Delta é depois menos antes. A variação usa o tempo anterior como denominador. Cold refere-se ao perfil novo. Warm é a média de três execuções.

| Variante | Regime | Marco | Antes ms | Depois ms | Delta ms | Variação |
|---|---|---|---:|---:|---:|---:|
| Portable EXE | Cold de perfil | Electron | 13.418,5 | 8.054,7 | -5.363,8 | -40,0% |
| Portable EXE | Cold de perfil | Janela | 13.668,0 | 8.302,7 | -5.365,3 | -39,3% |
| Portable EXE | Cold de perfil | OK | 14.150,2 | 8.586,3 | -5.563,9 | -39,3% |
| Portable EXE | Cold de perfil | Interação | 14.473,7 | 8.974,1 | -5.499,6 | -38,0% |
| Portable EXE | Média warm | Electron | 19.862,5 | 8.004,6 | -11.857,9 | -59,7% |
| Portable EXE | Média warm | Janela | 20.207,9 | 8.250,4 | -11.957,5 | -59,2% |
| Portable EXE | Média warm | OK | 21.159,9 | 8.539,4 | -12.620,5 | -59,6% |
| Portable EXE | Média warm | Interação | 21.364,2 | 8.937,4 | -12.426,9 | -58,2% |
| Pasta do build | Cold de perfil | Electron | 552,3 | 81,3 | -471,0 | -85,3% |
| Pasta do build | Cold de perfil | Janela | 1.274,8 | 387,9 | -886,9 | -69,6% |
| Pasta do build | Cold de perfil | OK | 2.404,0 | 633,4 | -1.770,6 | -73,7% |
| Pasta do build | Cold de perfil | Interação | 2.533,6 | 802,9 | -1.730,7 | -68,3% |
| Pasta do build | Média warm | Electron | 12,0 | 11,8 | -0,2 | -1,7% |
| Pasta do build | Média warm | Janela | 182,4 | 189,9 | 7,5 | 4,1% |
| Pasta do build | Média warm | OK | 364,6 | 369,5 | 4,9 | 1,4% |
| Pasta do build | Média warm | Interação | 584,0 | 560,5 | -23,5 | -4,0% |

### Resumo até a interação

| Variante | Cold de perfil ms | Média warm ms | Mediana warm ms | Mínimo–máximo warm ms |
|---|---:|---:|---:|---:|
| Portable EXE | 8.974,1 | 8.937,4 | 8.927,3 | 8.856,1–9.028,7 |
| Pasta do build | 802,9 | 560,5 | 558,4 | 550,3–572,9 |
| ZIP extraído | 1.116,4 | 582,4 | 576,1 | 548,9–622,2 |
| Instalado | 894,9 | 577,1 | 553,1 | 545,2–633,0 |

Na média warm, **ZIP e instalado abriram 8.355 a 8.360 ms antes do EXE portable da mesma série**, uma diferença de cerca de **93,5%**. Os intervalos warm do ZIP, do instalado e da pasta de controle se sobrepõem. A instalação e a extração removem o preparo recorrente da abertura.

O EXE portable atual teve média 12.427 ms inferior ao baseline inicial. Cada abertura continuou escrevendo aproximadamente 865 MB lógicos e extraindo em uma pasta temporária. A variação entre séries, com o mesmo código empacotado e sem controle de cache do SO e carga de fundo, impede atribuir esse resultado a uma melhoria no launcher. No diagnóstico repetido, a cópia alcançou a escrita final por volta de 8.147 ms. O Electron apareceu em 8.485,5 ms e a interação em 9.400,8 ms. A espera após a escrita final variou entre as rodadas diagnósticas. A origem dessa espera não foi isolada por ETW.

A pasta quente variou pouco até a interação, de 584,0 ms antes para 560,5 ms depois. As amostras não sustentam ganho ou regressão de código no shell. Os testes preservam a distinção entre perfil novo e cache físico frio. O desempenho de perfis com projetos numerosos, histórico grande ou integrações ativas continua em aberto. As medições atuais justificam priorizar o ZIP ou instalado para uso diário e manter alterações internas condicionadas a um perfil representativo que reproduza gargalo residual.

## Correção do EBUSY no empacotamento

O erro ocorre na gravação dos recursos de `release/win-unpacked/Agent Control.exe`, após aplicar os fuses e antes de começar a gerar ZIP, instalador e portable. A pilha do electron-builder 26.18.0 aponta para `app-builder-lib/out/util/resEdit.js` e o Node retorna `EBUSY` na chamada `open`. Um teste com um arquivo temporário aberto para leitura, sem compartilhamento de escrita, reproduziu o mesmo código e mensagem no Windows. O processo que manteve o executável real aberto não foi identificado.

Os scripts de distribuição usam `scripts/package-windows.cjs` para invocar o CLI original e repassar seus argumentos. No Windows, se o CLI terminar com falha e relatar o bloqueio de escrita de um EXE em `win-unpacked`, o script espera 1 s e tenta novamente. Se o erro persistir, espera mais 3 s e faz uma terceira e última tentativa. Erros de outro tipo e processos interrompidos retornam falha. O empacotamento conserva a aplicação dos fuses e a edição dos recursos do executável.

O teste controlado verificou recuperação, esgotamento das tentativas, mensagem fragmentada entre blocos da saída, caminhos com apóstrofo, erros não correspondentes e interrupção por sinal. Um empacotamento usando `--config.directories.output` confirmou o repasse da opção. Biome, tipagem e os 260 testes passaram. A revisão independente aprovou a abordagem e apontou o caso de caminho com apóstrofo, coberto no teste final.

### Confirmação com o comando final

`npm run dist` em 20/12/2026 às 23h16, horário local. A primeira tentativa reproduziu o EBUSY real no executável de staging. Após a pausa de 1 s, a segunda passou pela edição de recursos, gerou os três artefatos e terminou com código 0. Os três arquivos tiveram data de modificação posterior ao início do comando. O ZIP passou no teste de integridade. O executável e o ASAR do ZIP conferiram com a pasta gerada, e os fuses configurados continuaram aplicados.

| Artefato regenerado | Bytes | SHA-256 |
|---|---:|---|
| `AgentControl-0.1.0-setup.exe` | 121.709.666 | `6904feadcae35ac9e4369e7e94f93597ea44cf34d19d1de73d6f0591cdd49af6` |
| `AgentControl-0.1.0-portable.zip` | 153.836.316 | `17757883e1baee3bd0a7cb3f723317b025aaa61524f4a6669b15f1eec94e90a5` |
| `AgentControl-0.1.0-portable.exe` | 110.765.614 | `9a905c543be8aa59942e3e72b92b68ebb3e18be696d048c3b584058ca035cf8e` |
