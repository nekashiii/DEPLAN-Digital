"""
DAG `sehab_pipeline` — Fiscalização HIS/HMP: planilhas -> bronze -> silver -> gold -> dashboard.

    extrair -> bronze -> geocodificar -> [dbt: seeds, modelos e snapshot, 1 task por nó] -> qualidade -> publicar
                                                                                                   \\-> relatorio

Decisões:
- Cada nó do dbt vira uma task (astronomer-cosmos), então dá para ver e reprocessar um modelo só.
- Write-Audit-Publish: o dbt escreve nas camadas, a task `qualidade` roda todos os testes e só se
  passarem a task `publicar` gera o JSON que o dashboard lê. Teste falhou: o painel fica na última versão boa.
- A data de referência de cada carga é a data lógica da execução ({{ ds }}). Por isso o histórico pode
  ser reconstruído com `airflow backfill create` (max_active_runs=1 garante a ordem do snapshot).
- DuckDB aceita um escritor por vez: max_active_tasks=1.
- As tasks chamam as mesmas funções de pipeline/steps.py que o CLI usa (nada de lógica duplicada na DAG).
"""
from __future__ import annotations

import logging
import os
from datetime import datetime, timedelta
from pathlib import Path

from airflow.exceptions import AirflowFailException
from airflow.sdk import Asset, dag, get_current_context, task
from airflow.utils.trigger_rule import TriggerRule
from cosmos import DbtTaskGroup, ExecutionConfig, ProfileConfig, ProjectConfig, RenderConfig
from cosmos.constants import InvocationMode, LoadMode, TestBehavior

SEHAB_HOME = Path(os.environ.get('SEHAB_HOME', Path(__file__).resolve().parents[2]))
DBT_DIR = SEHAB_HOME / 'dbt'
DBT_EXECUTABLE = os.environ.get('DBT_EXECUTABLE', 'dbt')
MANIFEST = DBT_DIR / 'target' / 'manifest.json'
GOLD_ASSET = Asset('file:///opt/sehab/data/gold/dados.json', extra={'camada': 'gold', 'consumidor': 'dashboard'})

log = logging.getLogger(__name__)


def _alerta_falha(context):
    """Mesmo alerta do CLI (pipeline/alerta.py): log + webhook se ALERTA_WEBHOOK_URL estiver definido."""
    from pipeline.alerta import alertar
    ti = context['task_instance']
    alertar(f'{ti.dag_id}.{ti.task_id} falhou na carga {context.get("ds")} (tentativa {ti.try_number})',
            str(context.get('exception') or '')[:1500])


@dag(
    dag_id='sehab_pipeline',
    description='Planilhas da Fiscalização HIS/HMP -> DuckDB (bronze/silver/gold) -> dashboard',
    schedule='0 9 * * 1-5',                  # dias úteis, 06:00 em Brasília (09:00 UTC)
    start_date=datetime(2025, 1, 6),
    catchup=False,                           # histórico é refeito por backfill explícito
    max_active_runs=1,
    max_active_tasks=1,
    default_args={'owner': 'dados', 'retries': 2, 'retry_delay': timedelta(minutes=2),
                  'on_failure_callback': _alerta_falha},
    tags=['sehab', 'dbt', 'duckdb', 'portfolio'],
    doc_md=__doc__,
)
def sehab_pipeline():

    @task
    def extrair(ds=None):
        from pipeline import steps
        return {'inicio': datetime.now().isoformat(), **steps.extract(ds), 'fim': datetime.now().isoformat()}

    @task
    def bronze(ds_nodash=None, ds=None, run_id=None):
        from pipeline import steps
        carga_id = f'{ds_nodash}-{abs(hash(run_id)) % 16**6:06x}'
        ini = datetime.now().isoformat()
        info = steps.bronze(carga_id, ds)
        return {'inicio': ini, 'carga_id': carga_id, **info, 'fim': datetime.now().isoformat()}

    @task
    def geocodificar():
        from pipeline import steps
        ini = datetime.now().isoformat()
        return {'inicio': ini, **steps.geo(), 'fim': datetime.now().isoformat()}

    transformar = DbtTaskGroup(
        group_id='dbt',
        project_config=ProjectConfig(DBT_DIR, manifest_path=MANIFEST if MANIFEST.exists() else None,
                                     env_vars={'DUCKDB_PATH': str(SEHAB_HOME / 'data/warehouse/sehab.duckdb')}),
        profile_config=ProfileConfig(profile_name='sehab', target_name='dev',
                                     profiles_yml_filepath=DBT_DIR / 'profiles.yml'),
        # subprocesso: cada task abre e fecha o DuckDB (o arquivo aceita um escritor por vez)
        execution_config=ExecutionConfig(dbt_executable_path=DBT_EXECUTABLE, invocation_mode=InvocationMode.SUBPROCESS),
        render_config=RenderConfig(load_method=LoadMode.DBT_MANIFEST if MANIFEST.exists() else LoadMode.DBT_LS,
                                   test_behavior=TestBehavior.NONE),     # testes rodam juntos em `qualidade`
        operator_args={'vars': {'data_referencia': '{{ ds }}'}, 'install_deps': False},
    )

    @task
    def qualidade(ds=None):
        """Audit: todos os testes dbt. Falhou -> exceção -> `publicar` não roda."""
        from pipeline import steps
        ini = datetime.now().isoformat()
        resultados = steps.dbt('test', ds)
        return {'inicio': ini, 'testes': steps.resumo_testes(resultados), 'resultados': resultados,
                'fim': datetime.now().isoformat()}

    @task(outlets=[GOLD_ASSET])
    def publicar(ds=None):
        from pipeline import steps
        ini = datetime.now().isoformat()
        return {'inicio': ini, **steps.serve(ds), 'fim': datetime.now().isoformat()}

    @task(trigger_rule=TriggerRule.ALL_DONE)
    def relatorio(ds=None):
        """Grava data/gold/pipeline_run.json (tela /pipeline), com sucesso ou falha."""
        from pipeline import steps
        ti = get_current_context()['ti']
        x = {t: ti.xcom_pull(task_ids=t) for t in ('extrair', 'bronze', 'geocodificar', 'qualidade', 'publicar')}

        def seg(d):
            return round((datetime.fromisoformat(d['fim']) - datetime.fromisoformat(d['inicio'])).total_seconds(), 2)

        etapas = []
        for tid, nome, camada in [('extrair', 'Extract: planilhas de origem', 'raw'),
                                  ('bronze', 'Bronze: ingestão crua + auditoria', 'bronze'),
                                  ('geocodificar', 'Geo: geocodificação incremental', 'geo')]:
            if x[tid]:
                etapas.append({'etapa': nome, 'camada': camada, 'segundos': seg(x[tid]), 'status': 'ok',
                               'detalhes': {k: v for k, v in x[tid].items() if k not in ('inicio', 'fim')}})
        q = x['qualidade']
        if x['geocodificar'] and q:
            dur = (datetime.fromisoformat(q['fim']) - datetime.fromisoformat(x['geocodificar']['fim'])).total_seconds()
            modelos = len(transformar.children) if hasattr(transformar, 'children') else None
            etapas.append({'etapa': 'dbt: silver + snapshot + gold + testes', 'camada': 'silver/gold',
                           'segundos': round(dur, 2), 'status': 'ok',
                           'detalhes': {'modelos': modelos, 'snapshots': 1, 'testes': q['testes']}})
        if x['publicar']:
            etapas.append({'etapa': 'Serve: publica JSON para o dashboard', 'camada': 'serve',
                           'segundos': seg(x['publicar']), 'status': 'ok',
                           'detalhes': {k: v for k, v in x['publicar'].items() if k not in ('inicio', 'fim')}})
        ok = bool(x['publicar'])
        inicio = datetime.fromisoformat(x['extrair']['inicio']) if x['extrair'] else datetime.now()
        steps.relatorio(carga_id=(x['bronze'] or {}).get('carga_id', ds), data_referencia=ds,
                        fonte=os.environ.get('FONTE', 'demo'), etapas=etapas,
                        dbt_resultados=(q or {}).get('resultados', []), inicio=inicio,
                        status='sucesso' if ok else 'falhou',
                        erro=None if ok else 'uma ou mais tasks falharam (veja o Airflow)', orquestrador='airflow')
        if not ok:      # o relatório é a última task: sem isso a execução apareceria como sucesso
            raise AirflowFailException('pipeline não publicou: veja as tasks com falha')

    e, b, g = extrair(), bronze(), geocodificar()
    q, p, r = qualidade(), publicar(), relatorio()
    e >> b >> g >> transformar >> q >> p >> r
    q >> r


sehab_pipeline()
