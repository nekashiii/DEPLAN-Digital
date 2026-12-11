"""
ENRIQUECIMENTO GEO: endereço -> (lat, lon) -> subprefeitura.

Incremental: cada endereço (normalizado) é geocodificado UMA vez e fica no cache geo.cache,
que sobrevive entre execuções. A cada rodada só vão para o geocodificador os endereços novos, mais os que
falharam há mais de GEO_RETENTAR_FALHAS_DIAS dias (padrão 7): falha de geocoding costuma ser temporária
(serviço fora, endereço corrigido, regra de limpeza nova) e não deve ficar presa no cache para sempre.

Antes de geocodificar, tira "S/N", "s/nº" e "sem número" do endereço: não é parte do nome da rua e atrapalha
o geocodificador (o Nominatim, por exemplo, não acha "Rua X, S/N" mas acha "Rua X").

Provedores:
  - 'simulado' (padrão / demo): determinístico, sem rede. Se a rua está em pipeline/ref/ruas_sp.csv
    (ruas reais do OpenStreetMap), devolve o ponto sobre a rua; senão sorteia um ponto dentro de uma
    subprefeitura a partir do hash do endereço e "falha" em ~1% dos casos, para o pipeline ter que lidar
    com endereço não localizado, como acontece de verdade.
  - 'nominatim': OpenStreetMap (1 consulta/s, como no sistema original). Use só com dados reais.

Depois do geocoding, a subprefeitura é calculada por point-in-polygon nos 32 polígonos oficiais.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import os
import random
import re
import time

import duckdb

from . import geo
from .carga import inserir_em_lote

_SEM_NUMERO = re.compile(r'[,\s]*\b(?:s\s*/\s*n[º°o]?|sem\s+n[uú]mero)\.?(?=[\s,]|$)', re.IGNORECASE)


def limpar_para_geocodificar(endereco: str) -> str:
    """'Rua X, S/N' -> 'Rua X'. Só tira a marca de "sem número"; o resto do endereço fica como veio."""
    return _SEM_NUMERO.sub('', endereco).strip(' ,')


def geocodificar_simulado(endereco: str) -> tuple[float, float] | None:
    """Sem rede e determinístico. Rua presente em pipeline/ref/ruas_sp.csv -> ponto sobre a rua real;
    senão, ponto sorteado dentro de uma subprefeitura. ~1% dos endereços "não são localizados"."""
    endereco = limpar_para_geocodificar(endereco)
    chave = geo.norm_endereco(endereco)
    if not chave:
        return None
    semente = int(hashlib.sha1(chave.encode()).hexdigest()[:12], 16)
    rng = random.Random(semente)
    if rng.random() < 0.01:
        return None
    ponto = geo.ponto_da_rua(endereco)
    if ponto:
        return ponto
    sub = rng.choices(list(geo.PESOS_SUB), weights=list(geo.PESOS_SUB.values()))[0]
    return geo.ponto_aleatorio_em(sub, rng)


def geocodificar_nominatim(endereco: str) -> tuple[float, float] | None:     # pragma: no cover (rede)
    import requests
    time.sleep(1.1)
    q = f'{limpar_para_geocodificar(endereco)}, São Paulo, SP, Brasil'
    params: dict[str, str | int] = {'q': q, 'format': 'json', 'limit': 1}
    r = requests.get('https://nominatim.openstreetmap.org/search', params=params,
                     headers={'User-Agent': 'sehab-pipeline-portfolio/1.0'}, timeout=30)
    r.raise_for_status()
    j = r.json()
    return (float(j[0]['lat']), float(j[0]['lon'])) if j else None


PROVEDORES = {'simulado': geocodificar_simulado, 'nominatim': geocodificar_nominatim}

# de onde vêm os endereços (tabela bronze, coluna)
_FONTES = [('hishmp__construtora', 'endereco'), ('hishmp__airbnb', 'endereco'),
           ('hishmp__dacao', 'endereco'), ('resumo__multas_totais', 'endereco')]


def enriquecer(con: duckdb.DuckDBPyConnection, provedor: str | None = None) -> dict:
    provedor = provedor or os.environ.get('GEOCODER', 'simulado')
    fn = PROVEDORES[provedor]
    con.execute('CREATE SCHEMA IF NOT EXISTS geo')
    con.execute("""CREATE TABLE IF NOT EXISTS geo.cache (
        chave VARCHAR PRIMARY KEY, endereco VARCHAR, lat DOUBLE, lon DOUBLE,
        subprefeitura VARCHAR, status VARCHAR, provedor VARCHAR, geocodificado_em TIMESTAMP)""")

    union = ' UNION '.join(f'SELECT DISTINCT "{c}" AS e FROM bronze.{t} WHERE "{c}" IS NOT NULL' for t, c in _FONTES)
    enderecos = [r[0] for r in con.execute(union).fetchall()]
    dias = int(os.environ.get('GEO_RETENTAR_FALHAS_DIAS', '7'))
    retentadas = con.execute(f"""DELETE FROM geo.cache WHERE status = 'nao_encontrado'
                                 AND geocodificado_em < now()::TIMESTAMP - INTERVAL {dias} DAY""").fetchone()
    em_cache = {r[0] for r in con.execute('SELECT chave FROM geo.cache').fetchall()}

    novos, vistos = [], set()
    for e in enderecos:
        k = geo.norm_endereco(e)
        if k and k not in em_cache and k not in vistos:
            vistos.add(k)
            novos.append((k, e.replace('\xa0', ' ').strip()))

    agora = dt.datetime.now().replace(microsecond=0)
    linhas: list[tuple] = []
    for k, e in novos:
        try:
            p = fn(e)
        except Exception:
            p = None
        if p:
            sub = geo.subprefeitura_do_ponto(*p)
            linhas.append((k, e, p[0], p[1], sub, 'ok' if sub else 'fora_do_municipio', provedor, agora))
        else:
            linhas.append((k, e, None, None, None, 'nao_encontrado', provedor, agora))
    inserir_em_lote(con, 'geo.cache', linhas)

    # ponte endereço cru (como está na planilha) -> chave do cache; o dbt junta por aqui
    con.execute('CREATE OR REPLACE TABLE geo.enderecos_vistos (endereco VARCHAR PRIMARY KEY, chave VARCHAR)')
    inserir_em_lote(con, 'geo.enderecos_vistos', [(e, geo.norm_endereco(e)) for e in enderecos])

    total = con.execute('SELECT count(*) FROM geo.cache').fetchone()[0]  # type: ignore[index]  # count(*) sempre devolve 1 linha
    return {'enderecos_distintos': len({geo.norm_endereco(e) for e in enderecos} - {''}),
            'novos_geocodificados': len(linhas), 'falhas_retentadas': retentadas[0] if retentadas else 0,
            'em_cache': total, 'provedor': provedor}
