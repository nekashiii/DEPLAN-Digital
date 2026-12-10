"""
Baixa ruas residenciais reais de São Paulo do OpenStreetMap e grava pipeline/ref/ruas_sp.csv.

Roda UMA vez (precisa de internet) e o CSV vai para o repositório:

    python -m pipeline.tools.baixar_ruas_osm            # ~1-3 min, baixa ~30 MB do Overpass
    python -m pipeline.tools.baixar_ruas_osm --por-sub 200

Para que serve: o gerador de dados fictícios passa a usar nomes de ruas reais e o geocodificador simulado
devolve um ponto SOBRE a rua. Assim o mapa e o Street View mostram cidade de verdade em vez de pontos
sorteados no meio de um parque.

O que é real e o que não é:
- real: nome da rua e um ponto no traçado dela (vértice do meio). Nada mais.
- fictício: número do imóvel (não é usado), empresa, CNPJ, processo, multa. Não ligamos multa inventada
  a um prédio ou empresa que existe.

Filtros: só `highway=residential|living_street` com nome; fora nomes genéricos (Rua A, Rua 1, Rua Projetada,
Viela, Particular...), que costumam não ter Street View; só nomes que existem em UMA subprefeitura, para o
endereço ser inequívoco; no máximo N ruas por subprefeitura, sorteadas com semente fixa.

Dados © colaboradores do OpenStreetMap, licença ODbL (https://www.openstreetmap.org/copyright).
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import re
import sys
from collections import defaultdict
from pathlib import Path

from .. import geo

ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']

# município de São Paulo pelo código do IBGE (mais seguro que procurar pelo nome)
CONSULTA = """
[out:json][timeout:300][maxsize:536870912];
area["boundary"="administrative"]["admin_level"="8"]["IBGE:GEOCODIGO"="3550308"]->.sp;
way(area.sp)["highway"~"^(residential|living_street)$"]["name"];
out tags geom;
"""

GENERICO = re.compile(
    r'^(rua|travessa|viela|passagem|beco|acesso|alameda|avenida)\s+([a-z]{1,2}|\d+[a-z]?)$'
    r'|projetad|particular|sem (nome|denomina|sa[ií]da)|^viela|^beco|^passagem|^escadaria|^acesso|^servid[aã]o'
    r'|^estrada particular|condom[ií]nio',
    re.IGNORECASE)


def baixar(timeout: int = 360) -> dict:
    import requests
    ultimo = None
    for url in ENDPOINTS:
        try:
            r = requests.post(url, data={'data': CONSULTA}, timeout=timeout,
                              headers={'User-Agent': 'sehab-platform-portfolio/1.0'})
            r.raise_for_status()
            return r.json()
        except Exception as e:      # tenta o próximo espelho
            ultimo = e
            print(f'[osm] {url} falhou: {e}', file=sys.stderr)
    raise SystemExit(f'Não consegui baixar do Overpass: {ultimo}')


def selecionar(elementos: list[dict], por_sub_n: int, seed: int) -> list[dict]:
    # chave do nome (sem acento/maiúsculas, a mesma do geocodificador) -> [(sub, lat, lon, n_vertices, nome)]
    por_nome: dict[str, list] = defaultdict(list)
    for el in elementos:
        nome = (el.get('tags') or {}).get('name', '').strip()
        g = el.get('geometry') or []
        if not nome or len(g) < 2 or GENERICO.search(nome):
            continue
        meio = g[len(g) // 2]
        lat, lon = round(meio['lat'], 6), round(meio['lon'], 6)
        sub = geo.subprefeitura_do_ponto(lat, lon)
        if sub:
            por_nome[geo.chave_rua(nome)].append((sub, lat, lon, len(g), nome))

    por_sub: dict[str, list[dict]] = defaultdict(list)
    for trechos in por_nome.values():
        if len({t[0] for t in trechos}) != 1:          # mesmo nome em mais de uma subprefeitura: ambíguo
            continue
        sub, lat, lon, _, nome = max(trechos, key=lambda t: t[3])   # trecho mais longo
        por_sub[sub].append({'logradouro': nome, 'lat': lat, 'lon': lon, 'subprefeitura': sub})

    rng = random.Random(seed)
    saida = []
    for sub in sorted(por_sub):
        lista = sorted(por_sub[sub], key=lambda r: r['logradouro'])
        saida += sorted(rng.sample(lista, min(por_sub_n, len(lista))), key=lambda r: r['logradouro'])
    return saida


def gravar(linhas: list[dict], destino: Path = geo.RUAS_CSV) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    with destino.open('w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['logradouro', 'lat', 'lon', 'subprefeitura'])
        w.writeheader()
        w.writerows(linhas)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--por-sub', type=int, default=150, help='máximo de ruas por subprefeitura')
    ap.add_argument('--seed', type=int, default=42)
    ap.add_argument('--json', type=Path, help='usar uma resposta do Overpass já salva em vez de baixar')
    ap.add_argument('--salvar-json', type=Path, help='guardar a resposta bruta do Overpass')
    a = ap.parse_args(argv)

    bruto = json.loads(a.json.read_text(encoding='utf-8')) if a.json else baixar()
    if a.salvar_json:
        a.salvar_json.write_text(json.dumps(bruto), encoding='utf-8')
    linhas = selecionar(bruto.get('elements', []), a.por_sub, a.seed)
    if not linhas:
        raise SystemExit('Nenhuma rua selecionada: confira a resposta do Overpass.')
    gravar(linhas)
    subs = {rua['subprefeitura'] for rua in linhas}
    print(f'[osm] {len(linhas)} ruas em {len(subs)} subprefeituras -> {geo.RUAS_CSV}')
    print('[osm] agora apague data/warehouse e rode o backfill para regenerar o histórico com as ruas novas.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
