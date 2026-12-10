"""
Backfill: reconstrói o histórico rodando o pipeline para várias datas de referência, EM ORDEM.

Cada data gera as planilhas como estavam naquele dia; o snapshot do dbt compara com a carga anterior
e registra quem mudou de etapa. Na última data roda o build completo, com testes, e publica.

    python -m pipeline.backfill --inicio 2025-01-06 --fim 2026-12-10 --dias 14

(No Airflow o equivalente é: airflow backfill create --dag-id sehab_pipeline --from-date ... --to-date ...)
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys
import time

from .run import executar

# o que precisa rodar nas datas intermediárias: só o caminho até o snapshot
SELECT_HISTORICO = '+snap_processo_situacao'


def datas(inicio: dt.date, fim: dt.date, dias: int) -> list[dt.date]:
    out, d = [], inicio
    while d < fim:
        out.append(d)
        d += dt.timedelta(days=dias)
    return out + [fim]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--inicio', type=dt.date.fromisoformat, default=dt.date(2025, 1, 6))
    ap.add_argument('--fim', type=dt.date.fromisoformat, default=dt.date.today())
    ap.add_argument('--dias', type=int, default=14, help='intervalo entre cargas (padrão: quinzenal)')
    a = ap.parse_args(argv)

    lista = datas(a.inicio, a.fim, a.dias)
    t0 = time.perf_counter()
    for i, d in enumerate(lista, 1):
        ultima = i == len(lista)
        rel = executar(d, publicar=ultima, select_dbt=None if ultima else SELECT_HISTORICO, silencioso=not ultima)
        print(f'[backfill] {i:>3}/{len(lista)}  {d}  {rel["status"]}', flush=True)
        if rel['status'] != 'sucesso':
            return 1
    print(f'[backfill] {len(lista)} cargas em {time.perf_counter() - t0:.0f}s')
    return 0


if __name__ == '__main__':
    sys.exit(main())
