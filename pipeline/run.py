"""
Executa o pipeline inteiro numa chamada (sem Airflow):

    extract -> bronze -> geo -> dbt build (silver, snapshot, gold + testes) -> serve -> relatório

    python -m pipeline.run                              # data de referência = hoje, FONTE=demo
    python -m pipeline.run --data-referencia 2026-06-01 # como as planilhas estavam nesse dia
    python -m pipeline.run --pular-extract              # reaproveita o que já está em data/raw

Em produção quem chama estas mesmas etapas é a DAG do Airflow (airflow/dags/sehab_pipeline.py).
Se algum teste com severidade "error" falhar, nada é publicado e o processo sai com erro:
o dashboard continua mostrando a última versão boa.
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import sys
import time
import uuid

from . import steps
from .alerta import alertar

# No Windows, com a saída redirecionada (ex.: subprocess do app), o stdout usa cp1252 e
# os símbolos ▶ ✔ ✖ do log quebram com UnicodeEncodeError, derrubando o pipeline.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, 'reconfigure'):
        _stream.reconfigure(encoding='utf-8', errors='replace')


def _log(msg: str) -> None:
    print(f'[{dt.datetime.now():%H:%M:%S}] {msg}', flush=True)


def executar(data_referencia: dt.date | None = None, fonte: str | None = None, pular_extract: bool = False,
             publicar: bool = True, select_dbt: str | None = None, silencioso: bool = False) -> dict:
    data_referencia = data_referencia or dt.date.today()
    fonte = fonte or os.environ.get('FONTE', 'demo')
    carga_id = f'{data_referencia:%Y%m%d}-{uuid.uuid4().hex[:6]}'
    inicio = dt.datetime.now()
    etapas: list[dict] = []
    dbt_res: list[dict] = []
    log = (lambda m: None) if silencioso else _log

    def etapa(nome: str, camada: str, fn):
        t0 = time.perf_counter()
        log(f'▶ {nome}')
        try:
            info = fn()
        except Exception as e:
            etapas.append({'etapa': nome, 'camada': camada, 'segundos': round(time.perf_counter() - t0, 2),
                           'status': 'erro', 'erro': str(e), 'detalhes': {}})
            log(f'✖ {nome}: {e}')
            raise
        seg = round(time.perf_counter() - t0, 2)
        etapas.append({'etapa': nome, 'camada': camada, 'segundos': seg, 'status': 'ok',
                       'detalhes': info if isinstance(info, dict) else {}})
        log(f'✔ {nome} ({seg}s)')
        return info

    status, erro = 'sucesso', None
    try:
        if not pular_extract:
            etapa('Extract: planilhas de origem', 'raw', lambda: steps.extract(data_referencia, fonte))
        etapa('Bronze: ingestão crua + auditoria', 'bronze', lambda: steps.bronze(carga_id, data_referencia))
        etapa('Geo: geocodificação incremental', 'geo', steps.geo)

        def transformar():
            dbt_res.extend(steps.dbt('build', data_referencia, select_dbt))
            return {'modelos': sum(r['tipo'] == 'model' for r in dbt_res),
                    'snapshots': sum(r['tipo'] == 'snapshot' for r in dbt_res),
                    'testes': steps.resumo_testes(dbt_res)}
        etapa('dbt: silver + snapshot + gold + testes', 'silver/gold', transformar)
        if publicar:
            etapa('Serve: publica JSON para o dashboard', 'serve', lambda: steps.serve(data_referencia))
    except Exception as e:
        status, erro = 'falhou', str(e)

    rel = {'status': status}
    if publicar or status != 'sucesso':
        rel = steps.relatorio(carga_id, data_referencia, fonte, etapas, dbt_res, inicio, status, erro)
    log(f'pipeline {status} — data de referência {data_referencia} — carga {carga_id}')
    if status != 'sucesso':
        etapa_falha = next((e['etapa'] for e in etapas if e['status'] == 'erro'), '?')
        alertar(f'pipeline falhou na etapa "{etapa_falha}" (carga {carga_id}, referência {data_referencia})',
                'O dashboard continua mostrando a última versão boa. Erro: ' + str(erro)[:1500])
    return rel


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--data-referencia', type=dt.date.fromisoformat, default=None)
    ap.add_argument('--fonte', default=None, help='demo | sharepoint | local (padrão: $FONTE ou demo)')
    ap.add_argument('--pular-extract', action='store_true')
    a = ap.parse_args(argv)
    rel = executar(a.data_referencia, a.fonte, a.pular_extract)
    return 0 if rel['status'] == 'sucesso' else 1


if __name__ == '__main__':
    sys.exit(main())
