"""
Etapas do pipeline como funções independentes.

São as MESMAS funções usadas pelo CLI (pipeline/run.py), pelo backfill (pipeline/backfill.py)
e pelas tasks da DAG do Airflow (airflow/dags/sehab_pipeline.py). Cada uma recebe só o que precisa,
é idempotente para a mesma data de referência e devolve um dicionário com o que fez.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import sys
from pathlib import Path
from typing import Any

import duckdb

RAIZ = Path(os.environ.get('SEHAB_HOME', Path(__file__).resolve().parents[1]))
RAW = RAIZ / 'data' / 'raw'
WAREHOUSE = Path(os.environ.get('DUCKDB_PATH', RAIZ / 'data' / 'warehouse' / 'sehab.duckdb'))
GOLD = RAIZ / 'data' / 'gold'
DBT_DIR = RAIZ / 'dbt'


def _data(d) -> dt.date:
    if d is None:
        return dt.date.today()
    return d if isinstance(d, dt.date) else dt.date.fromisoformat(str(d)[:10])


def _conectar() -> duckdb.DuckDBPyConnection:
    WAREHOUSE.parent.mkdir(parents=True, exist_ok=True)
    return duckdb.connect(str(WAREHOUSE))


# ------------------------------------------------------------------ extract
def extract(data_referencia=None, fonte: str | None = None) -> dict:
    from .extract import extrair
    arquivos = extrair(RAW, fonte, data_referencia=_data(data_referencia))
    return {'arquivos': [p.name for p in arquivos.values()]}


# ------------------------------------------------------------------ bronze
class CargaForaDeOrdem(RuntimeError):
    """Carga com data anterior à última já ingerida: quebraria o histórico (SCD2) do snapshot."""


def ultima_carga(con) -> dt.date | None:
    existe = con.execute("SELECT count(*) FROM duckdb_tables() WHERE schema_name = 'bronze' "
                         "AND table_name = '_cargas'").fetchone()[0]
    return con.execute('SELECT max(data_referencia) FROM bronze._cargas').fetchone()[0] if existe else None


def checar_ordem(con, data_referencia) -> None:
    """Reprocessar o mesmo dia é permitido (idempotente); voltar no tempo não."""
    ultima, d = ultima_carga(con), _data(data_referencia)
    if ultima and d < ultima:
        raise CargaForaDeOrdem(
            f'carga de {d} chegou depois da de {ultima}. O snapshot só anda para frente: '
            f'para reconstruir o passado, apague o warehouse e rode o backfill em ordem.')


def bronze(carga_id: str, data_referencia=None) -> dict:
    from .contracts import ARQ_HISHMP, ARQ_RESUMO
    from .ingest import ingerir
    arquivos = {'resumo': RAW / ARQ_RESUMO, 'hishmp': RAW / ARQ_HISHMP}
    con = _conectar()
    try:
        checar_ordem(con, data_referencia)
        return {'tabelas': ingerir(con, arquivos, carga_id, _data(data_referencia))}
    finally:
        con.close()


# ------------------------------------------------------------------ geo
def geo() -> dict:
    from .enrich_geo import enriquecer
    con = _conectar()
    try:
        return enriquecer(con)
    finally:
        con.close()


# ------------------------------------------------------------------ dbt
# Versões em que o dbt-core travado em requirements.txt roda. Fora disso ele quebra com erros
# obscuros do mashumaro (ex.: 'Field "schema" ... is not serializable' no Python 3.15).
PYTHON_DBT = ((3, 12), (3, 13))


def _checar_python_do_dbt(versao: tuple[int, int] | None = None) -> None:
    v = versao or sys.version_info[:2]
    if not PYTHON_DBT[0] <= v <= PYTHON_DBT[-1]:
        raise RuntimeError(
            f'o dbt não roda no Python {v[0]}.{v[1]}: use {PYTHON_DBT[0][0]}.{PYTHON_DBT[0][1]} a '
            f'{PYTHON_DBT[-1][0]}.{PYTHON_DBT[-1][1]} (veja .python-version e a seção "Sem Docker" do README).')


def dbt(comando: str = 'build', data_referencia=None, select: str | None = None) -> list[dict]:
    """Roda o dbt e devolve o resultado de cada nó.

    Por padrão roda dentro do processo (dbtRunner). Se DBT_EXECUTABLE estiver definido (no Airflow o dbt
    mora num virtualenv separado, como o Cosmos recomenda), chama o executável e lê target/run_results.json.
    """
    os.environ['DUCKDB_PATH'] = str(WAREHOUSE)
    args = [comando, '--project-dir', str(DBT_DIR), '--profiles-dir', str(DBT_DIR), '--quiet', '--no-use-colors',
            '--vars', json.dumps({'data_referencia': _data(data_referencia).isoformat()})]
    if select:
        # só testes cujos pais foram TODOS selecionados (evita testar modelo que não rodou)
        args += ['--select', select, '--indirect-selection', 'cautious']

    executavel = os.environ.get('DBT_EXECUTABLE')
    excecao: str | BaseException | None
    if executavel:
        import subprocess
        proc = subprocess.run([executavel, *args], capture_output=True, text=True)
        rr = DBT_DIR / 'target' / 'run_results.json'
        brutos = json.loads(rr.read_text())['results'] if rr.exists() else []
        resultados = [{'nome': r['unique_id'].split('.')[-1] if r['unique_id'].split('.')[0] != 'test'
                       else r['unique_id'].split('.')[2], 'tipo': r['unique_id'].split('.')[0],
                       'status': r['status'], 'falhas': r.get('failures'),
                       'segundos': round(r.get('execution_time') or 0, 3)} for r in brutos]
        sucesso = proc.returncode == 0
        excecao = (proc.stdout + proc.stderr)[-2000:]
    else:
        _checar_python_do_dbt()
        from dbt.cli.main import dbtRunner
        res = dbtRunner().invoke(args)
        resultados = []
        brutos_dbt: Any = res.result or []     # RunExecutionResult no build/run/test
        for r in brutos_dbt:
            node = r.node
            resultados.append({'nome': node.name, 'tipo': getattr(node.resource_type, 'value', str(node.resource_type)),
                               'status': str(getattr(r.status, 'value', r.status)),
                               'falhas': getattr(r, 'failures', None), 'segundos': round(r.execution_time or 0, 3)})
        sucesso, excecao = res.success, res.exception
    if not sucesso:
        falhas = [r['nome'] for r in resultados if r['status'] in ('error', 'fail')]
        raise RuntimeError(f'dbt {comando} falhou: {falhas or excecao}')
    return resultados


def resumo_testes(resultados: list[dict]) -> dict:
    testes = [r for r in resultados if r['tipo'] == 'test']
    return {'total': len(testes), 'pass': sum(t['status'] == 'pass' for t in testes),
            'warn': sum(t['status'] == 'warn' for t in testes),
            'fail': sum(t['status'] in ('fail', 'error') for t in testes)}


# ------------------------------------------------------------------ serve
def serve(data_referencia=None) -> dict:
    from .export import exportar
    con = _conectar()
    try:
        return exportar(con, GOLD, extras={'data_referencia': _data(data_referencia).strftime('%d/%m/%Y')})
    finally:
        con.close()


# ------------------------------------------------------------------ relatório
def _q(con, sql: str, campos: tuple) -> list[dict]:
    try:
        return [dict(zip(campos, r, strict=True)) for r in con.execute(sql).fetchall()]
    except duckdb.Error:
        return []


def relatorio(carga_id: str, data_referencia, fonte: str, etapas: list[dict], dbt_resultados: list[dict],
              inicio: dt.datetime, status: str, erro: str | None = None, orquestrador: str = 'cli') -> dict:
    """Monta e grava data/gold/pipeline_run.json (o que a tela /pipeline mostra)."""
    fim = dt.datetime.now()
    rel = {'carga_id': carga_id, 'data_referencia': _data(data_referencia).isoformat(), 'fonte': fonte,
           'orquestrador': orquestrador, 'inicio': inicio.isoformat(timespec='seconds'),
           'fim': fim.isoformat(timespec='seconds'), 'duracao_segundos': round((fim - inicio).total_seconds(), 2),
           'status': status, 'etapas': etapas, 'dbt': dbt_resultados}
    if erro:
        rel['erro'] = erro
    if WAREHOUSE.exists():
        con = _conectar()
        try:
            camadas = []
            for schema, tabela in con.execute('''SELECT schema_name, table_name FROM duckdb_tables()
                    WHERE schema_name IN ('bronze','silver','gold','geo','snapshots') ORDER BY 1, 2''').fetchall():
                n = con.execute(f'SELECT count(*) FROM "{schema}"."{tabela}"').fetchone()[0]  # type: ignore[index]
                camadas.append({'camada': schema, 'tabela': tabela, 'linhas': n})
            rel['camadas'] = camadas
            rel['quarentena'] = _q(con, '''SELECT tabela, motivo, count(*) FROM silver.stg_rejeitados
                                           GROUP BY ALL ORDER BY 3 DESC''', ('tabela', 'motivo', 'linhas'))
            rel['quarentena_exemplos'] = _q(con, '''SELECT tabela, linha, valor_original, motivo FROM (
                    SELECT *, row_number() OVER (PARTITION BY tabela, motivo ORDER BY linha) AS n
                    FROM silver.stg_rejeitados) WHERE n <= 2 ORDER BY tabela, linha''',
                                            ('tabela', 'linha', 'valor_original', 'motivo'))
            rel['funil'] = _q(con, 'SELECT etapa, processos FROM gold.mart_funil_sancionatorio ORDER BY ordem',
                              ('etapa', 'processos'))
            rel['historico'] = {
                'tempo_por_etapa': _q(con, '''SELECT etapa, processos, passagens_concluidas, media_dias, mediana_dias,
                        p90_dias, em_andamento, idade_media_em_andamento FROM gold.mart_tempo_por_etapa
                        ORDER BY ordem_etapa''', ('etapa', 'processos', 'passagens_concluidas', 'media_dias',
                                                  'mediana_dias', 'p90_dias', 'em_andamento',
                                                  'idade_media_em_andamento')),
                'evolucao': _q(con, '''SELECT strftime(data_referencia, '%Y-%m-%d'), etapa, processos
                        FROM gold.mart_evolucao_etapas ORDER BY 1, 2''', ('data', 'etapa', 'processos')),
                'cargas': _q(con, '''SELECT count(DISTINCT data_referencia), min(data_referencia)::varchar,
                        max(data_referencia)::varchar FROM bronze._cargas''', ('cargas', 'primeira', 'ultima')),
            }
        finally:
            con.close()
    GOLD.mkdir(parents=True, exist_ok=True)
    (GOLD / 'pipeline_run.json').write_text(json.dumps(rel, ensure_ascii=False, indent=2, default=str),
                                            encoding='utf-8')
    return rel
