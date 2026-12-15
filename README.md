# SEHAB Platform · Fiscalização HIS/HMP

[![CI](https://github.com/nekashiii/DEPLAN-Digital/actions/workflows/pipeline.yml/badge.svg)](https://github.com/nekashiii/DEPLAN-Digital/actions/workflows/pipeline.yml)

> **Resumo em 30 segundos**
> - **Problema:** duas planilhas preenchidas à mão, cheias de erro, eram a única fonte de um painel de fiscalização.
> - **Solução:** pipeline bronze → silver → gold (DuckDB + dbt) orquestrado pelo Airflow, com 33 testes de qualidade e publicação só depois da auditoria.
> - **Stack:** Python · Airflow 3 · dbt · DuckDB · Flask · Docker · GitHub Actions (lint, tipos, testes e teste no navegador).
> - **Demo:** [sehab-platform.onrender.com](https://sehab-platform.onrender.com) (login `demo` / `demo`). Todos os dados são fictícios.
> - **Dois painéis:** fiscalização (alimentado pelo pipeline) e PROG, a produção habitacional por subprefeitura.
> - **Destaque:** benchmark de volume achou o gargalo da carga e derrubou o bronze de 23 s para 3 s; abrir a tabela de detalhe caiu de 12,3 s para 0,9 s.

Painel de fiscalização de Habitação de Interesse Social (HIS) e Habitação de Mercado Popular (HMP),
com um **pipeline de dados em camadas** (bronze → silver → gold) que transforma duas planilhas operacionais
bagunçadas em indicadores confiáveis, testados e rastreáveis.

> ⚠️ **Todos os dados deste repositório são fictícios.** As planilhas são geradas por
> `pipeline/generate_fake_data.py` com a mesma *estrutura* e a mesma *sujeira* das planilhas reais,
> mas nenhuma empresa, CNPJ, pessoa ou processo é real. Só os nomes de rua são reais (OpenStreetMap), sempre
> sem número de imóvel, para o mapa e o Street View mostrarem cidade de verdade.

**Demo:** [sehab-platform.onrender.com](https://sehab-platform.onrender.com) · acesse com `demo` / `demo` → Dashboard Fiscalização · Dashboard PROG · Pipeline de dados

| Dashboard Fiscalização | Tela Pipeline de dados | DAG no Airflow |
|---|---|---|
| ![dashboard](docs/img/tela_dashboard.png) | ![pipeline](docs/img/tela_pipeline.png) | ![dag](docs/img/airflow_dag_overview.png) |

**Em uma frase:** duas planilhas preenchidas à mão viram um warehouse em camadas (DuckDB + dbt), com contratos de
schema, quarentena, 33 testes de qualidade, histórico SCD tipo 2 e publicação só depois da auditoria, orquestrado
pelo Airflow em Docker.

---

## O problema

O setor acompanhava a fiscalização em duas planilhas online, preenchidas à mão por várias pessoas:

| Planilha | O que tem |
|---|---|
| **Fiscalização HIS e HMP** | empreendimentos notificados, unidades HIS 1 / HIS 2 / HMP, processos Airbnb e dação em pagamento |
| **Resumo Fiscalização** | uma aba por etapa do processo sancionatório: multas totais, aguardando cálculo da multa, prazo de 15 dias, multas cobradas, canceladas, alegações finais, recurso ao prefeito |

A primeira versão do painel dependia do Power Automate para copiar números prontos.
Esta versão lê as planilhas direto e faz o trabalho de engenharia de dados no meio.

### A sujeira que o pipeline resolve

| Problema na origem | Onde é tratado |
|---|---|
| Linha de título acima do cabeçalho; uma aba sem cabeçalho nenhum | `pipeline/ingest.py` (detecção do cabeçalho) |
| Coluna renomeada ou apagada | `pipeline/contracts.py` → a carga **para** (schema drift) em vez de gerar número errado |
| Datas em 3 formatos (data do Excel, `22/08/2025`, `8/27/2025`) | macro `data_br` (formato por coluna) |
| Valores em número, `R$ 1.234,56` e `#REF!` | macro `numero_br` |
| Espaços invisíveis (`\xa0`), caixa alta/baixa misturada | macro `limpar_texto` |
| Mesma empresa escrita de jeitos diferentes | `dim_empresa` (1 por CNPJ, nome mais frequente) |
| Linhas copiadas em duplicidade, linha de TOTAL, nº de processo inválido | `stg_rejeitados` (**quarentena visível**, nada some em silêncio) |
| Nº do processo digitado na coluna errada | `stg_resumo_etapas` |
| Status com data colada (`12/02/2026-Processo arquivado`) | separado em `data_status` + `status_texto` |
| Abas do Resumo sem endereço | JOIN pelo nº SEI com a planilha HIS/HMP traz empresa, endereço e subprefeitura |

---

## Dashboard PROG

O segundo painel acompanha a **produção habitacional**: quantas unidades (UHs) e cartas de crédito saem, onde e em que estágio estão.
Ele lê outra planilha, a consolidada do programa, com abas de provisão, urbanização, melhorias e reformas de conjuntos e as metas mensais por subprefeitura.

![Dashboard PROG](docs/img/tela_prog.png)

- **19 painéis em 6 grupos:** provisão (UHs entregues e cartas de crédito), UHs contratadas e obras a iniciar, urbanização,
  reformas de conjuntos, melhorias habitacionais e um balanço da gestão.
- **Atualização sem recarregar:** quem tem a planilha nova faz o upload na própria tela (`/prog/upload`, só `.xlsx` válido)
  e todas as abas abertas recebem o aviso por SSE (`/prog/events`) e redesenham os gráficos. Na demo, cada sessão tem a sua cópia, então um visitante não troca os dados de outro.
- **Processamento no navegador:** a planilha é lida com SheetJS e os gráficos saem em Chart.js, D3 e Leaflet; o servidor só guarda e entrega o arquivo.
- **Diferença para o painel de fiscalização:** o PROG ainda lê a planilha direto, sem passar pelo pipeline em camadas. Levá-lo para o bronze/silver/gold
  é o próximo passo natural (ver *Limitações*).

---

## Arquitetura

```mermaid
flowchart LR
    subgraph Origem["Origem (FONTE = demo | sharepoint | local)"]
        A1[Resumo Fiscalização.xlsx]
        A2[Fiscalização HIS e HMP.xlsx]
    end
    subgraph Airflow["Airflow 3 · DAG sehab_pipeline · dias úteis 06:00"]
        direction LR
        E[extrair] --> BR[bronze<br/>contrato de schema<br/>+ log de cargas]
        BR --> GE[geocodificar<br/>cache incremental]
        GE --> DBT[[dbt via Cosmos<br/>1 task por modelo]]
        DBT --> Q{qualidade<br/>33 testes}
        Q -->|passou| PU[publicar]
        Q -.->|falhou: painel fica<br/>na última versão boa| X((x))
        PU --> R[relatorio]
    end
    subgraph DuckDB["DuckDB (um arquivo)"]
        B[(bronze<br/>texto cru + linhagem)]
        S[(silver<br/>limpo, tipado<br/>+ quarentena)]
        SN[(snapshots<br/>SCD tipo 2)]
        O[(gold<br/>fatos, dimensões, marts)]
    end
    A1 & A2 --> E
    BR --- B
    DBT --- S & SN & O
    PU --> J[JSON gold<br/>Asset do Airflow]
    J --> W[Flask · Dashboards]
    R --> P[Tela Pipeline<br/>testes, tempos,<br/>histórico, quarentena]
```

### A DAG

![Grafo da DAG com o grupo do dbt aberto](docs/img/airflow_dag_graph.png)

| Task | O que faz |
|---|---|
| `extrair` | baixa as duas planilhas (SharePoint) ou, na demo, **gera a versão das planilhas daquele dia**: processos andam de etapa, multas são cobradas ou canceladas, entram empresas novas |
| `bronze` | cada aba vira tabela, tudo como texto, com `_arquivo`, `_linha`, `_carga_id`, `_hash_linha`. Valida o contrato de colunas (coluna sumiu → a carga para) e recusa carga com data anterior à última |
| `geocodificar` | endereço → lat/lon → subprefeitura (32 polígonos oficiais), só para endereço novo |
| `dbt.*` | um task por nó do dbt (astronomer-cosmos): staging, intermediate, snapshot, marts. Dá para ver e reprocessar um modelo só |
| `qualidade` | roda todos os testes do dbt. É o **audit** do Write-Audit-Publish |
| `publicar` | só roda se a auditoria passou: gera o JSON que o painel lê (escrita atômica) e emite o Asset `dados.json` |
| `relatorio` | roda sempre: grava `pipeline_run.json` (etapas, tempos, testes, quarentena, histórico) para a tela Pipeline |

Garantias: `max_active_runs=1` (o snapshot precisa das cargas em ordem), `max_active_tasks=1` (DuckDB tem um
escritor por vez), `retries=2`, callback de alerta em falha, data de referência = data lógica da execução (`{{ ds }}`),
o que deixa o histórico reconstruível com backfill.

![Execução agendada: 26 tasks com sucesso](docs/img/airflow_dag_run.png)

### Camadas

| Camada | O que é | Tabelas |
|---|---|---|
| **raw** | as planilhas como vieram | `data/raw/*.xlsx` |
| **bronze** | cópia fiel em texto + linhagem; `bronze._cargas` audita toda carga (sha256, linhas, colunas, data de referência) | 11 tabelas |
| **geo** | cache de geocodificação | `geo.cache`, `geo.enderecos_vistos` |
| **silver** | limpeza e tipagem, formato longo das etapas, quarentena | `stg_*`, `int_*` |
| **snapshots** | situação de cada processo ao longo do tempo (SCD tipo 2, `dbt snapshot`) | `snap_processo_situacao` |
| **gold** | modelo dimensional + marts do painel | `dim_empresa`, `dim_subprefeitura`, `fct_notificacao`, `fct_etapa_processo`, `fct_airbnb`, `fct_dacao`, `mart_kpis`, `mart_mapa_subprefeitura`, `mart_funil_sancionatorio`, `mart_evolucao_etapas`, `mart_tempo_por_etapa` |

### Histórico (SCD tipo 2)
As planilhas só mostram **o agora**: quando um processo sai de "aguardando cálculo da multa" e vira "multa aplicada", a
informação de quando isso aconteceu se perde. O snapshot do dbt compara cada carga com a anterior e guarda só o que
mudou (`dbt_valid_from` / `dbt_valid_to`). Com isso o painel responde perguntas que a planilha não responde:

- **quantos processos havia em cada etapa** em qualquer data (`mart_evolucao_etapas`);
- **quanto tempo cada etapa leva**, mediana e p90 (`mart_tempo_por_etapa`): por exemplo, o cálculo da multa é o gargalo.

O relógio do snapshot é a data de referência da carga, não a hora do servidor (macro `snapshot_get_time`), então
reprocessar é determinístico. O teste `assert_snapshot_sem_sobreposicao` garante que nenhum processo tem duas
versões válidas ao mesmo tempo.

### Qualidade de dados
33 testes dbt a cada execução: chaves únicas e não nulas, integridade referencial, valores aceitos,
CNPJ com 14 dígitos, multa não negativa, **reconciliação** (KPI = soma do fato), alarme se mais de 5%
das linhas caírem na quarentena, cobertura mínima de geocodificação e integridade do histórico.
Teste de severidade `error` falhou → `publicar` não roda e o painel continua na última versão boa.

### Alertas e frescor
Pipeline verde não garante painel em dia. Três sinais cobrem os modos de falha:

| o que deu errado | quem percebe | como |
|---|---|---|
| uma etapa falhou | `pipeline/alerta.py` (no `pipeline.run` e no callback de falha do DAG) | POST `{"text": ...}` em `ALERTA_WEBHOOK_URL` (Slack, Teams e Google Chat aceitam esse formato); sem a variável, só vai para o log |
| o pipeline parou de rodar | monitor de uptime batendo em `/healthz` | com `GOLD_MAX_HORAS` > 0, responde **503** se o `dados.json` publicado é mais velho que isso; mostra também o status da última execução |
| a planilha parou de ser atualizada | teste dbt `assert_fonte_atualizada_nos_ultimos_14_dias` (`warn`) | mesmo sha256 há mais de 14 dias de cargas: os números estão congelados na origem |

**Determinístico**: rodar o mesmo dia duas vezes publica exatamente os mesmos JSONs (há teste para isso). Empate na
grafia oficial da empresa tem desempate fixo e o export sai na ordem da planilha (`ORDER BY _linha`), em vez da ordem
em que o DuckDB terminou cada thread. Sem isso, um diff entre duas cargas mostraria "mudanças" que não existem.

### Decisões
- **DuckDB + dbt** em vez de um banco servidor: o volume é de milhares de linhas, roda em segundos num arquivo só,
  e o dbt dá SQL versionado, testes, documentação e linhagem.
- **Sem Spark**: Spark resolve volume que não cabe numa máquina; aqui seria custo e complexidade sem ganho.
  O desenho em camadas é o mesmo de um lakehouse, então migrar para Spark/Databricks muda o motor, não o modelo.
- **Airflow + Cosmos**: o Airflow cuida de agenda, retry, backfill e alerta; o Cosmos transforma o projeto dbt em
  tasks a partir do `manifest.json` (gerado no build da imagem, sem `dbt ls` a cada parse). O dbt roda num virtualenv
  próprio para não brigar com as dependências do Airflow.
- **Mesma lógica no CLI e na DAG**: as tasks só chamam `pipeline/steps.py`. `python -m pipeline.run` faz exatamente
  o mesmo sem Airflow (é o que o Render e o CI usam).
- **Bronze só com texto**: nenhuma conversão na entrada; se a limpeza errar, dá para reprocessar sem perder o original.
- **Contrato com o front**: o export gera o mesmo JSON que o painel já consumia, então o front não mudou.
- **Geografia real, fatos fictícios**: os endereços da demo usam nomes de ruas residenciais reais do OpenStreetMap
  (`pipeline/ref/ruas_sp.csv`, sem número de imóvel) e o ponto no mapa fica sobre a rua, então o Street View mostra
  cidade de verdade. Empresas, processos e multas continuam inventados, para não ligar multa falsa a um prédio real.
  Dados de ruas © colaboradores do OpenStreetMap (ODbL).
- **Versões travadas**: `requirements.in` lista o que o projeto usa; `requirements.txt` é o lock gerado pelo `uv`
  (`make lock`), o mesmo no Docker, no CI e no Render. Python fixado em 3.12 (`.python-version`): o dbt ainda não roda
  no 3.14+, e o pipeline recusa versões fora de 3.12–3.13 com uma mensagem clara em vez de um erro obscuro.
- **Site simples de propósito (1 processo)**: o servidor só lê a camada gold; as notificações em tempo real (SSE)
  ficam em memória e o pipeline, quando roda pelo site, é um subprocesso com lock. Isso exige gunicorn com 1 worker
  (com threads), o que basta para o volume de um painel interno. Para escalar: Redis pub/sub no lugar da fila em
  memória e o pipeline só pelo Airflow (já é assim no `docker compose`).
- **Front sem build**: HTML + CSS + JS puros servidos pelo Flask (Leaflet, Chart.js e D3 via CDN). Cada painel tem
  um `.css` e um `.js` em `app/static/`; o JS do PROG ainda é um arquivo único (~4 mil linhas) com estado global.
  Testes de navegador (Playwright, `pytest -m e2e`) abrem os painéis e falham com qualquer erro de JS ou
  requisição quebrada; são a rede de segurança para quebrar o PROG em ES modules depois.
- **Seguro por padrão**: o servidor não sobe com `DEMO_MODE=1` e dados reais (`FONTE` ≠ `demo`), nem fora do demo
  sem `SECRET_KEY` (ou com o valor de exemplo).
- **Dados fictícios de propósito**: os dados reais são de órgão público e têm CPF, CNPJ e endereços (LGPD).
  O gerador separa o "mundo" (empresas e processos que evoluem no tempo, a partir de uma semente) da "sujeira"
  (erros de digitação, formatos misturados, duplicatas), então dá para testar o pipeline com a bagunça real sem expor ninguém.

### Volume (benchmark)
O gerador aceita uma escala (`DEMO_ESCALA`, ou `--escala` no `generate_fake_data`) que multiplica empresas, processos,
fluxos, Airbnb e dação. `python -m pipeline.tools.benchmark` roda o pipeline inteiro em cada escala, num diretório
temporário isolado, e mede cada etapa pelo próprio relatório da execução
(resultado completo em [`docs/benchmark.md`](docs/benchmark.md)):

Mediana de 3 rodadas por escala, num notebook (Windows 11, 12 CPUs), com o warehouse vazio:

| escala | linhas no bronze | maior aba (limite do Excel: 1.048.576) | extract* | bronze | geo | dbt (18 modelos + 33 testes) | serve | total |
|---|---|---|---|---|---|---|---|---|
| 1x | 1.385 | 821 | 2,7 s | 2,2 s | 0,9 s | 28,3 s | 0,4 s | 37 s |
| 10x | 13.651 | 8.176 | 15,6 s | 10,6 s | 1,0 s | 28,2 s | 2,2 s | 59 s |
| 100x | 138.248 | 82.140 (8%) | 150,5 s | 67,8 s | 1,6 s | 28,5 s | 22,6 s | 266 s |

\* na demo o extract é o gerador escrevendo os .xlsx; em produção é só o download das planilhas.

**O que o benchmark mostrou e o que mudou:**
- **Gargalo achado: `executemany` no DuckDB.** O bronze e o geo inseriam linha a linha (~330 linhas/s): em 10x o bronze
  levava 104 s e o geo 51 s. Agora as linhas vão para um CSV temporário e entram num único `read_csv`
  (`pipeline/carga.py`, ~40 mil linhas/s, preservando vazio × NULL, aspas e quebras de linha). Em 1x o bronze caiu de
  23 s para 3 s, com o mesmo resultado publicado byte a byte.
- **O dbt não é o gargalo**: fica em ~28 s de 1x a 100x. É custo fixo (subir o dbt, compilar 18 modelos, rodar
  33 testes); o DuckDB transforma 138 mil linhas sem esforço.
- **O gargalo agora é ler .xlsx** (openpyxl, ~2 mil linhas/s): com a carga em lote, quase todo o tempo do bronze é
  leitura da planilha. Como a fonte é Excel, o teto é ~1 milhão de linhas por aba (~1.270x); se a fonte crescer
  até lá, o próximo passo é trocar o leitor (ex.: `python-calamine`) ou pedir a fonte em CSV/Parquet, medindo de novo.
- **O geo não cresce**: os endereços são ruas (sem número), então o cache incremental acerta quase tudo.
- **O serve cresce linearmente** porque gera o JSON de detalhe com todas as linhas (`detalhes.json`, 14 MB em 10x).
  Gerar é barato; o problema era **mandar** tudo isso para o navegador, o que resolvi na entrega (abaixo).

**Entrega para o navegador.** Antes, abrir uma tabela de detalhe ou o painel do mapa baixava o `detalhes.json`
inteiro. Agora o **pipeline publica a gold já fatiada e comprimida** (`data/gold/fatias/`: uma categoria por arquivo
para a tabela, uma categoria × subprefeitura para o mapa, tudo em gzip) e o site só envia arquivos prontos, com ETag
(304 quando o navegador já tem a versão). Cada publicação vai para um diretório novo e um ponteiro (`fatias/ATUAL`) é
trocado de forma atômica, então o site nunca lê uma publicação pela metade. Busca, ordenação e exportação continuam
no navegador, sobre a categoria inteira, então a tela se comporta igual.

Por que no pipeline e não no servidor: a primeira versão fazia o parse e o gzip no servidor, com cache. Funcionou na
minha máquina e travou no Render grátis (0,1 CPU): as rotas que liam a gold ficavam presas e o worker reiniciava.
Fatiar na publicação tira todo o trabalho pesado do caminho da requisição. Reproduzido com Docker nos limites do
Render (`--cpus=0.1 --memory=512m`, gunicorn): 48 requisições simultâneas em 1,9 s, sem falha, 58 MB de memória.

Medido no navegador, base 10x, rede simulada de 4G (10 Mbps):

| ação | antes | depois |
|---|---|---|
| abrir a tabela de notificados (9.800 linhas) | 12,3 s · 14,1 MB | 0,9 s · 0,44 MB |
| abrir o painel do mapa de uma subprefeitura | 13,1 s · 15,5 MB | 0,14 s · 0,01 MB |
| reabrir a mesma tabela | instantâneo (memória) | instantâneo (memória) |

---

## Limitações e próximos passos
O que este projeto **não** resolve, e o que eu faria a seguir:

- **A fonte é Excel.** O teto é o da planilha (1.048.576 linhas por aba); no benchmark 100x a maior aba usa 8% disso.
  Antes de chegar perto, a origem tem que virar banco ou API, e o bronze passa a ler de lá (o resto não muda).
- **dbt sem modelos incrementais.** Reconstruir tudo leva ~28 s em qualquer escala testada; incremental traria
  complexidade (late data, `unique_key`, full refresh) para economizar segundos. Vale a pena quando o dbt passar de minutos.
- **Sem Spark** pelo mesmo motivo: 138 mil linhas cabem com folga num DuckDB.
- **Site com 1 worker.** SSE e o lock do pipeline vivem em memória; para mais de um processo, Redis pub/sub.
- **JS do PROG em um arquivo** (~4 mil linhas, estado global). Agora há testes de navegador para refatorar com segurança.
- **O PROG não passa pelo pipeline.** Ele lê a planilha no navegador, sem contrato de schema nem testes de dados; o caminho é dar a ele as mesmas camadas do painel de fiscalização.
- **A tabela de detalhe traz a categoria inteira** (gzip, ~0,4 MB em 10x), para busca e exportação ficarem no navegador.
  Em 100x (~4 MB) vale mover busca e ordenação para o servidor e paginar de verdade.
- **O gerador de dados fictícios fica fora do mypy**: é código de teste, cheio de aleatoriedade, e tipá-lo não pega bug.
- **Geocodificação real** (Nominatim) é limitada a 1 req/s; com dados reais, o cache incremental é o que a torna viável.

## Rodando

### Com Airflow (Docker)

```bash
cp .env.example .env            # Linux: echo "AIRFLOW_UID=$(id -u)" >> .env
docker compose up -d --build    # 1ª vez: ~5 min (build + backfill do histórico)
```

| Serviço | Endereço |
|---|---|
| Airflow (sem login, ambiente local) | http://localhost:8080 |
| Dashboard | http://localhost:5000 (`demo` / `demo`) |

Na primeira subida o `airflow-init` migra o banco do Airflow e reconstrói o histórico (35 cargas, em ordem).
Daí pra frente o scheduler roda a DAG nos dias úteis; para rodar agora: botão **Trigger** na UI ou
`docker compose exec airflow-scheduler airflow dags trigger sehab_pipeline`.

### Sem Docker

Precisa de **Python 3.12 ou 3.13** (o dbt ainda não roda no 3.14+; a versão do projeto está em `.python-version`).

```bash
python3.12 -m venv .venv && source .venv/bin/activate   # Windows: py -3.12 -m venv .venv && .venv\Scripts\activate
pip install -r requirements.txt     # versões travadas (geradas de requirements.in por `make lock`)

python -m pipeline.backfill   # histórico: roda o pipeline quinzenalmente de jan/2025 até hoje (~3 min)
python -m pipeline.run        # uma carga só (hoje): extract -> bronze -> geo -> dbt build -> JSON (~6 s)
python app/app.py             # http://localhost:5000  (demo / demo)

pytest -q                     # testes (a DAG é testada no CI, com Airflow instalado)
make dbt-docs                 # documentação e linhagem do dbt
```

### CI/CD
`.github/workflows/pipeline.yml`, em todo push e nos dias úteis:

1. **qualidade**: `ruff` (estilo e bugs comuns) e `mypy` (tipos), em versões fixas. Localmente: `make lint`.
2. **pipeline**: testes unitários, backfill + build completo com os 33 testes, teste ponta a ponta do contrato do
   dashboard, teste no navegador (Playwright + Chromium), `dbt docs` publicado no GitHub Pages e resumo da
   execução no job.
3. **airflow**: instala Airflow 3 com as constraints oficiais + Cosmos e valida a DAG (importa sem erro, ordem das
   etapas, Write-Audit-Publish, um task por modelo dbt, garantias de concorrência).
4. **docker**: valida o `docker-compose.yml` e builda as imagens.

**Render** (`render.yaml`): o build roda o backfill (histórico mensal) e o site sobe com gunicorn.

## Estrutura

```
airflow/    dags/sehab_pipeline.py · Dockerfile (Airflow + Cosmos + dbt em venv próprio)
pipeline/   steps (as etapas) · run (CLI) · backfill · extract · ingest (bronze) · contracts · enrich_geo · export · gerador fake · ref (ruas OSM) · tools (baixar ruas)
dbt/        staging (silver) · intermediate · snapshots · marts (gold) · macros de limpeza · testes · seed das subprefeituras
app/        Flask: login, seleção, Dashboard Fiscalização, Dashboard PROG, Pipeline de dados
            templates/ (HTML) · static/css e static/js (estilo e comportamento de cada painel)
docs/       benchmark.md (volume) · img/ (prints)
tests/      pytest: unidade, bordas (endereço, cabeçalho), site (rotas, upload, config), ponta a ponta, determinismo e DAG
docker-compose.yml   Postgres + Airflow (api-server, scheduler, dag-processor) + site
```

## Stack
Python · Apache Airflow 3 · astronomer-cosmos · dbt-core · DuckDB · Docker Compose · Flask · GitHub Actions ·
Faker · openpyxl · Leaflet / Chart.js / D3 no front
