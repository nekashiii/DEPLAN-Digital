"""
SERVE: publica a camada gold no formato que o dashboard já consome.

  data/gold/dados.json     -> KPIs + bloco "mapa" (GET /dados/carregar)
  data/gold/detalhes.json  -> linhas de cada card, para o clique -> tabela -> Excel (GET /dados/detalhes)
  data/gold/pontos.json    -> [lat, lon] de cada linha do detalhes, mesma ordem (GET /dados/pontos)
  data/gold/fatias/        -> as mesmas linhas já fatiadas e comprimidas (gzip), para o site só enviar arquivos:
      ATUAL                             nome da versão publicada (troca atômica)
      v<instante>/detalhes/<cat>.json.gz        uma categoria inteira (tabela)            GET /dados/detalhes?cat=
      v<instante>/mapa/<cat>/<slug>.json.gz     {linhas, pontos} de uma subprefeitura     GET /dados/mapa?cat=&sub=

O formato é o mesmo da versão antiga (Power Automate), então o front não precisou mudar.
"""
from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import json
import shutil
from pathlib import Path
from typing import Any

import duckdb

from . import geo

# categoria do mapa -> (rótulo, unidade)
MAPA_CATS = {
    'notificados': ('Notificados', 'processos'),
    'unidFisc': ('Unidades fiscalizadas', 'unidades'),
    'multas': ('Multas', 'processos'),
    'airbnb': ('Airbnb', 'processos'),
    'dacao': ('Dação em pagamento', 'processos'),
}

_ETAPA_BASE = '''"processo" AS "Nº Processo", empresa AS "Empresa", unidades AS "Unidades",
                 unidades_multadas AS "Unid. multadas", valor_multa AS "Valor da multa"'''

# chave do detalhes (= id do card no dashboard) -> SELECT na gold com os títulos das colunas
DETALHES_SQL: dict[str, str] = {
    'multas': f'''SELECT {_ETAPA_BASE}, aplicada_publicada AS "Aplicada ou Publicada", status AS "Status",
                         contribuinte AS "Contribuinte", endereco AS "Endereço", data_calculo AS "Data do cálculo"
                  FROM gold.fct_etapa_processo WHERE etapa = 'multas_totais' ''',
    'multadas': f'''SELECT {_ETAPA_BASE}, status AS "Status", endereco AS "Endereço"
                    FROM gold.fct_etapa_processo WHERE etapa = 'multas_totais' AND unidades_multadas > 0''',
    'cobradas': f'''SELECT {_ETAPA_BASE}, data_publicacao AS "Publicação da multa",
                           data_cobranca AS "Cobrança da multa",
                           status AS "Status do pagamento", fase_administrativa AS "Fase administrativa"
                    FROM gold.fct_etapa_processo WHERE etapa = 'multas_cobradas' ''',
    'canceladas': f'''SELECT {_ETAPA_BASE}, status_texto AS "Status", data_status AS "Data do status"
                      FROM gold.fct_etapa_processo WHERE etapa = 'multas_canceladas' ''',
    'alegFinais': f'''SELECT {_ETAPA_BASE}, status AS "Status"
                      FROM gold.fct_etapa_processo WHERE etapa = 'alegacoes_finais' ''',
    'recursoPrefeito': f'''SELECT {_ETAPA_BASE}, status AS "Status"
                           FROM gold.fct_etapa_processo WHERE etapa = 'recurso_prefeito' ''',
    'aguSmul': f'''SELECT {_ETAPA_BASE}, status AS "Situação", data_envio_smul AS "Enviado para cálculo em"
                   FROM gold.fct_etapa_processo WHERE etapa = 'aguardando_smul' ''',
    'prazo15': f'''SELECT {_ETAPA_BASE} FROM gold.fct_etapa_processo WHERE etapa = 'prazo_15_dias' ''',
    'aguAJ': '''SELECT "processo" AS "Nº Processo", empresa AS "Empresa", unidades AS "Unidades",
                       unidades_multadas AS "Unid. multadas", status AS "Observação"
                FROM gold.fct_etapa_processo WHERE etapa = 'aguardando_aj' ''',
    'notificados': '''SELECT status AS "Status", sei AS "Nº SEI", empresa AS "Empresa",
                             empreendimento AS "Empreendimento",
                             endereco AS "Endereço", his1 AS "HIS 1", his2 AS "HIS 2", hmp AS "HMP",
                             data_notificacao AS "Data da notificação"
                      FROM gold.fct_notificacao''',
    'airbnb': '''SELECT sei AS "Nº SEI", nome AS "Nome", empreendimento AS "Empreendimento", endereco AS "Endereço",
                        unidade AS "Unidade", his1 AS "HIS 1", his2 AS "HIS 2", hmp AS "HMP",
                        data_notificacao AS "Data da notificação", status AS "Status", observacao AS "Observação"
                 FROM gold.fct_airbnb''',
    'dacao': '''SELECT sei_mae AS "Nº SEI (Mãe)", sei_terrenista AS "Nº SEI (Terrenistas)", nome AS "Nome",
                       empreendimento AS "Empreendimento", endereco AS "Endereço", unidade AS "Unidade",
                       his1 AS "HIS 1", his2 AS "HIS 2", hmp AS "HMP", data_notificacao AS "Data da notificação",
                       observacao AS "Observação"
                FROM gold.fct_dacao''',
    'his1': '''SELECT sei AS "Nº SEI", empresa AS "Empresa", empreendimento AS "Empreendimento", endereco AS "Endereço",
                      his1 AS "Unidades HIS 1" FROM gold.fct_notificacao WHERE his1 > 0''',
    'his2': '''SELECT sei AS "Nº SEI", empresa AS "Empresa", empreendimento AS "Empreendimento", endereco AS "Endereço",
                      his2 AS "Unidades HIS 2" FROM gold.fct_notificacao WHERE his2 > 0''',
    'hmp': '''SELECT sei AS "Nº SEI", empresa AS "Empresa", empreendimento AS "Empreendimento", endereco AS "Endereço",
                     hmp AS "Unidades HMP" FROM gold.fct_notificacao WHERE hmp > 0''',
    'unidFisc': '''SELECT sei AS "Nº SEI", empresa AS "Empresa", empreendimento AS "Empreendimento",
                          endereco AS "Endereço", his1 AS "HIS 1", his2 AS "HIS 2", hmp AS "HMP",
                          total_unidades AS "Total de unidades"
                   FROM gold.fct_notificacao WHERE total_unidades > 0''',
}
DETALHES_SQL['unidSmul'] = DETALHES_SQL['aguSmul']
# de qual tabela vem a localização de cada categoria
_FONTE_GEO = {k: 'fct_etapa_processo' for k in DETALHES_SQL}
_FONTE_GEO.update({k: 'fct_notificacao' for k in ('notificados', 'his1', 'his2', 'hmp', 'unidFisc')})
_FONTE_GEO.update({'airbnb': 'fct_airbnb', 'dacao': 'fct_dacao'})


def _valor(v):
    if isinstance(v, (dt.date, dt.datetime)):
        return v.strftime('%d/%m/%Y')
    if isinstance(v, float):
        return round(v, 2)
    return '' if v is None else v


def _linhas(con, sql: str):
    """Executa o SELECT da categoria acrescentando lat/lon/subprefeitura, na ordem do arquivo de origem."""
    q = sql.strip().rstrip(';')
    corpo, _, onde = q.partition(' FROM ')
    # ORDER BY _linha: sem ele o DuckDB (paralelo) devolve as linhas em ordem diferente a cada execução
    sql_geo = (f'{corpo}, lat AS __lat, lon AS __lon, subprefeitura_nome AS "Subprefeitura" FROM {onde} '
               'ORDER BY _linha')
    rel = con.execute(sql_geo)
    cols = [d[0] for d in rel.description]
    linhas, pontos = [], []
    for row in rel.fetchall():
        reg = dict(zip(cols, row, strict=True))
        lat, lon = reg.pop('__lat'), reg.pop('__lon')
        linhas.append({k: _valor(v) for k, v in reg.items()})
        pontos.append([round(lat, 6), round(lon, 6)] if lat is not None else None)
    return linhas, pontos


def slug_sub(sub: str) -> str:
    """Nome de arquivo estável para uma subprefeitura (o site usa a mesma regra em app.py)."""
    return hashlib.sha1(sub.encode('utf-8')).hexdigest()[:12]


def _gz(obj) -> bytes:
    # mtime=0: o mesmo conteúdo gera os mesmos bytes (publicação determinística)
    return gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8'), 6, mtime=0)


def _gravar_fatias(gold_dir: Path, detalhes: dict, pontos: dict) -> int:
    """Fatias pré-comprimidas: o servidor web não faz parse nem compressão de nada grande (no Render o
    plano grátis tem 0,1 CPU; fazer isso por requisição travava o site).

    Cada publicação vai para um diretório novo (fatias/v<instante>/) e só então o ponteiro fatias/ATUAL é trocado
    (troca atômica de um arquivo minúsculo). Nada é movido enquanto o site lê, nem no Windows, e nunca há um
    momento sem dados. Versões antigas são apagadas depois, deixando a anterior para requisições em andamento."""
    base = gold_dir / 'fatias'
    versao = 'v' + dt.datetime.now().strftime('%Y%m%d%H%M%S%f')
    destino = base / versao
    n = 0
    for cat, linhas in detalhes.items():
        (destino / 'detalhes').mkdir(parents=True, exist_ok=True)
        (destino / 'detalhes' / f'{cat}.json.gz').write_bytes(_gz(linhas))
        por_sub: dict[str, dict[str, list]] = {}
        for r, pt in zip(linhas, pontos[cat], strict=True):
            sub = r.get('Subprefeitura')
            if sub:
                g = por_sub.setdefault(sub, {'linhas': [], 'pontos': []})
                g['linhas'].append(r)
                g['pontos'].append(pt)
        (destino / 'mapa' / cat).mkdir(parents=True, exist_ok=True)
        for sub, g in por_sub.items():
            (destino / 'mapa' / cat / f'{slug_sub(sub)}.json.gz').write_bytes(_gz(g))
        n += 1 + len(por_sub)
    destino.mkdir(parents=True, exist_ok=True)
    tmp = base / '.ATUAL.tmp'
    tmp.write_text(versao, encoding='utf-8')
    tmp.replace(base / 'ATUAL')
    antigas = sorted(d for d in base.iterdir() if d.is_dir() and d.name.startswith('v') and d.name != versao)
    for d in antigas[:-1]:                               # mantém a anterior; apaga o resto (se der)
        shutil.rmtree(d, ignore_errors=True)
    return n


def exportar(con: duckdb.DuckDBPyConnection, gold_dir: Path, extras: dict | None = None) -> dict:
    gold_dir.mkdir(parents=True, exist_ok=True)
    agora = dt.datetime.now().strftime('%d/%m/%Y %H:%M')

    rel = con.execute('SELECT * FROM gold.mart_kpis')
    kpis = rel.fetchone()
    if kpis is None:
        raise RuntimeError('gold.mart_kpis está vazio: o dbt não gerou os KPIs')
    dados: dict[str, Any] = {k: (float(v) if isinstance(v, float) else int(v or 0))
                             for k, v in zip([d[0] for d in rel.description], kpis, strict=True)}

    detalhes, pontos = {}, {}
    for cat, sql in DETALHES_SQL.items():
        detalhes[cat], pontos[cat] = _linhas(con, sql)

    # bloco "mapa" no mesmo formato que o dashboard espera
    cats = {}
    for cat, (rotulo, unidade) in MAPA_CATS.items():
        por_sub = dict(con.execute('''SELECT subprefeitura, valor FROM gold.mart_mapa_subprefeitura
                                      WHERE categoria = ? AND subprefeitura IS NOT NULL''', [cat]).fetchall())
        nao = con.execute('''SELECT coalesce(sum(valor), 0) FROM gold.mart_mapa_subprefeitura
                             WHERE categoria = ? AND subprefeitura IS NULL''', [cat]).fetchone()[0]  # type: ignore[index]
        loc = sum(por_sub.values())
        cats[cat] = {'rotulo': rotulo, 'unidade': unidade, 'total': int(loc + nao), 'localizado': int(loc),
                     'pendente': 0, 'naoLocalizado': int(nao), 'porSub': {k: int(v) for k, v in por_sub.items()}}
    dados['mapa'] = {'atualizadoEm': agora, 'geocodificando': False, 'aviso': '',
                     'nomes': geo.NOMES_BONITOS, 'cats': cats}
    dados['atualizado_por'] = 'Pipeline de dados (bronze → silver → gold)'
    dados['atualizado_em'] = agora
    if extras:
        dados.update(extras)

    for nome, obj in (('dados.json', dados), ('detalhes.json', detalhes), ('pontos.json', pontos)):
        tmp = gold_dir / f'.{nome}.tmp'
        tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding='utf-8')
        tmp.replace(gold_dir / nome)                      # troca atômica: o site nunca lê arquivo pela metade
    fatias = _gravar_fatias(gold_dir, detalhes, pontos)
    return {'kpis': len(dados) - 1, 'categorias_detalhe': len(detalhes),
            'linhas_detalhe': sum(len(v) for v in detalhes.values()), 'fatias': fatias}
