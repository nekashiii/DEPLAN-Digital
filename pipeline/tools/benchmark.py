"""
Benchmark de volume: roda o pipeline inteiro com o mundo fictício multiplicado e mede cada etapa.

    python -m pipeline.tools.benchmark                         # escalas 1, 10 e 50
    python -m pipeline.tools.benchmark --escalas 1 10 100 --repeticoes 3 --saida docs/benchmark.md

Cada escala roda num diretório temporário isolado (SEHAB_HOME próprio, warehouse vazio, cópia do projeto dbt),
num subprocesso, então nada em data/ é tocado e uma escala não aquece cache para a outra.
O tempo de cada etapa vem do próprio relatório do pipeline (data/gold/pipeline_run.json). Com --repeticoes N,
cada escala roda N vezes e a tabela mostra a mediana de cada etapa (num notebook a variação entre rodadas é grande).

Limite físico da fonte: as planilhas são .xlsx, e o Excel aceita no máximo 1.048.576 linhas por aba.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import platform
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
LIMITE_EXCEL = 1_048_576


def rodar(escala: int, data_referencia: dt.date) -> dict:
    with tempfile.TemporaryDirectory(prefix=f'sehab-bench-{escala}x-') as tmp:
        home = Path(tmp)
        shutil.copytree(RAIZ / 'dbt', home / 'dbt', ignore=shutil.ignore_patterns('target', 'logs', '.user.yml'))
        env = {k: v for k, v in os.environ.items() if k not in ('DUCKDB_PATH', 'DBT_EXECUTABLE')}
        env.update(SEHAB_HOME=str(home), DEMO_ESCALA=str(escala), FONTE='demo', GEOCODER='simulado',
                   PYTHONIOENCODING='utf-8', PYTHONPATH=str(RAIZ))
        t0 = time.perf_counter()
        proc = subprocess.run([sys.executable, '-m', 'pipeline.run', '--data-referencia', data_referencia.isoformat()],
                              cwd=RAIZ, env=env, capture_output=True, text=True, encoding='utf-8')
        total = time.perf_counter() - t0
        rel_path = home / 'data' / 'gold' / 'pipeline_run.json'
        if proc.returncode != 0 or not rel_path.exists():
            raise SystemExit(f'escala {escala}x falhou:\n{proc.stdout[-3000:]}\n{proc.stderr[-3000:]}')
        rel = json.loads(rel_path.read_text(encoding='utf-8'))
        bronze = {c['tabela']: c['linhas'] for c in rel.get('camadas', []) if c['camada'] == 'bronze'
                  and not c['tabela'].startswith('_')}
        xlsx_mb = sum(p.stat().st_size for p in (home / 'data' / 'raw').glob('*.xlsx')) / 1e6
        wh = home / 'data' / 'warehouse' / 'sehab.duckdb'
        testes: dict = next((e['detalhes'].get('testes') for e in rel['etapas']
                             if e['etapa'].startswith('dbt')), {})
        return {'escala': escala, 'total_s': round(total, 1),
                'etapas': {e['etapa'].split(':')[0]: e['segundos'] for e in rel['etapas']},
                'linhas_bronze': sum(bronze.values()), 'maior_aba': max(bronze.values(), default=0),
                'xlsx_mb': round(xlsx_mb, 1), 'warehouse_mb': round(wh.stat().st_size / 1e6, 1),
                'testes': f"{testes.get('pass', '?')}/{testes.get('total', '?')}"}


def mediana(rodadas: list[dict]) -> dict:
    """Uma linha por escala: mediana dos tempos de cada etapa e do total; o resto é igual entre rodadas."""
    r = dict(rodadas[0])
    r['etapas'] = {e: round(statistics.median(x['etapas'][e] for x in rodadas), 2) for e in rodadas[0]['etapas']}
    r['total_s'] = round(statistics.median(x['total_s'] for x in rodadas), 1)
    r['rodadas'] = len(rodadas)
    return r


def tabela(resultados: list[dict]) -> str:
    etapas = list(resultados[0]['etapas'])
    cab = ['escala', 'linhas (bronze)', 'maior aba', 'xlsx (MB)', *[f'{e} (s)' for e in etapas],
           'total (s)', 'warehouse (MB)', 'testes dbt']
    linhas = ['| ' + ' | '.join(cab) + ' |', '|' + '---|' * len(cab)]
    for r in resultados:
        uso = r['maior_aba'] / LIMITE_EXCEL
        linhas.append('| ' + ' | '.join([
            f"{r['escala']}x", f"{r['linhas_bronze']:,}".replace(',', '.'),
            f"{r['maior_aba']:,}".replace(',', '.') + f' ({uso:.0%} do limite)', str(r['xlsx_mb']),
            *[str(r['etapas'].get(e, '')) for e in etapas],
            str(r['total_s']), str(r['warehouse_mb']), r['testes']]) + ' |')
    return '\n'.join(linhas)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--escalas', type=int, nargs='+', default=[1, 10, 50])
    ap.add_argument('--repeticoes', type=int, default=1, help='rodadas por escala (a tabela usa a mediana)')
    ap.add_argument('--data-referencia', type=dt.date.fromisoformat, default=dt.date(2026, 6, 1))
    ap.add_argument('--saida', type=Path, help='grava a tabela em markdown (ex.: docs/benchmark.md)')
    a = ap.parse_args(argv)

    resultados = []
    for e in a.escalas:
        rodadas = []
        for i in range(a.repeticoes):
            print(f'[bench] escala {e}x, rodada {i + 1}/{a.repeticoes} ...', flush=True)
            rodadas.append(rodar(e, a.data_referencia))
            ultima = rodadas[-1]
            print(f"[bench]   {ultima['linhas_bronze']:,} linhas no bronze em {ultima['total_s']}s", flush=True)
        resultados.append(mediana(rodadas))
    md = tabela(resultados)
    print(md)
    if a.saida:
        maquina = f'{platform.system()} {platform.release()}, Python {platform.python_version()}, {os.cpu_count()} CPUs'
        cab = f'Data de referência {a.data_referencia} · {maquina} · mediana de {a.repeticoes} rodada(s) por escala'
        a.saida.write_text(f'{cab}\n\n{md}\n', encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
