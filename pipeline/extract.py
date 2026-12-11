"""
EXTRACT: traz as planilhas de origem para data/raw/.

  FONTE=demo        (padrão) gera as planilhas fictícias com a mesma estrutura das reais
  FONTE=sharepoint  baixa as planilhas de links do SharePoint/OneDrive (RESUMO_URL, HISHMP_URL no .env)
  FONTE=local       usa os .xlsx que já estiverem em data/raw/ (ex.: baixados à mão)
"""
from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

from .contracts import ARQ_HISHMP, ARQ_RESUMO


def _baixar_sharepoint(url: str, destino: Path) -> None:
    import requests

    tentativas = [url]
    m = re.match(r'(https://[^/]+)/:x:/g/(personal/[^/]+)/([^/?]+)', url)
    if m:
        tentativas.append(f'{m.group(1)}/{m.group(2)}/_layouts/15/download.aspx?share={m.group(3)}')
    ultimo = None
    for u in tentativas:
        try:
            r = requests.get(u, timeout=60, headers={'User-Agent': 'sehab-pipeline/1.0'})
        except requests.RequestException as e:
            ultimo = f'sem resposta ({e})'
            continue
        if r.status_code < 400 and r.content[:2] == b'PK':          # .xlsx é um zip
            destino.write_bytes(r.content)
            return
        ultimo = f'status {r.status_code}, tipo {r.headers.get("Content-Type", "?")}'
    raise RuntimeError(f'{destino.name} não veio como .xlsx ({ultimo}). '
                       'O link precisa ser "qualquer pessoa com o link".')


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def extrair(raw_dir: Path, fonte: str | None = None, seed: int = 42,
            data_referencia=None) -> dict[str, Path]:
    fonte = (fonte or os.environ.get('FONTE', 'demo')).lower()
    raw_dir.mkdir(parents=True, exist_ok=True)
    arquivos = {'resumo': raw_dir / ARQ_RESUMO, 'hishmp': raw_dir / ARQ_HISHMP}

    if fonte == 'demo':
        from .generate_fake_data import gerar
        # DEMO_ESCALA > 1: mais volume (benchmark em pipeline/tools/benchmark.py e a demo no Render, em 10x)
        gerar(raw_dir, seed, data_referencia, int(os.environ.get('DEMO_ESCALA', '1')))
    elif fonte == 'sharepoint':
        _baixar_sharepoint(os.environ['RESUMO_URL'], arquivos['resumo'])
        _baixar_sharepoint(os.environ['HISHMP_URL'], arquivos['hishmp'])
    elif fonte == 'local':
        faltando = [str(p) for p in arquivos.values() if not p.exists()]
        if faltando:
            raise FileNotFoundError(f'FONTE=local, mas faltam: {faltando}')
    else:
        raise ValueError(f'FONTE desconhecida: {fonte}')
    return arquivos
