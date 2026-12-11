"""
Testes da DAG do Airflow: importa sem erro e tem a forma esperada.
Rodam no job `airflow` do CI (precisam de apache-airflow + astronomer-cosmos e do manifest do dbt).
"""
from pathlib import Path

import pytest

pytest.importorskip('airflow')
pytest.importorskip('cosmos')

DAGS = Path(__file__).resolve().parents[1] / 'airflow' / 'dags'


@pytest.fixture(scope='module')
def dagbag():
    try:  # Airflow 3.2+ moveu o DagBag; o 3.1 (o da imagem) ainda o tem em airflow.models
        from airflow.dag_processing.dagbag import DagBag
    except ModuleNotFoundError:
        from airflow.models.dagbag import DagBag
    return DagBag(dag_folder=str(DAGS))


def test_dag_importa_sem_erros(dagbag):
    assert dagbag.import_errors == {}
    assert 'sehab_pipeline' in dagbag.dags


def test_ordem_das_etapas(dagbag):
    dag = dagbag.dags['sehab_pipeline']
    ids = set(dag.task_ids)
    assert {'extrair', 'bronze', 'geocodificar', 'qualidade', 'publicar', 'relatorio'} <= ids
    assert dag.get_task('bronze').upstream_task_ids == {'extrair'}
    assert dag.get_task('geocodificar').upstream_task_ids == {'bronze'}
    # publicar só depois da auditoria (Write-Audit-Publish)
    assert dag.get_task('publicar').upstream_task_ids == {'qualidade'}


def test_cada_no_do_dbt_vira_uma_task(dagbag):
    dag = dagbag.dags['sehab_pipeline']
    dbt = [t for t in dag.task_ids if t.startswith('dbt.')]
    assert 'dbt.snap_processo_situacao_snapshot' in dbt
    assert 'dbt.mart_kpis_run' in dbt
    assert len(dbt) >= 15


def test_garantias_de_execucao(dagbag):
    dag = dagbag.dags['sehab_pipeline']
    assert dag.max_active_runs == 1      # snapshot exige cargas em ordem
    assert dag.max_active_tasks == 1     # DuckDB: um escritor por vez
    assert dag.catchup is False
