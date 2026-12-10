"""
BRONZE: cada aba do contrato vira uma tabela no DuckDB, SEM limpeza.

- Todas as colunas entram como texto (VARCHAR), exatamente como estão na célula.
  Datas do Excel viram 'AAAA-MM-DD'; o resto (inclusive "R$ 1.234,56", "#REF!", \\xa0) fica igual.
- Cada linha ganha metadados de linhagem: _arquivo, _aba, _linha (nº da linha no Excel),
  _carga_id, _ingerido_em, _hash_linha e _data_referencia (o dia que a planilha retrata).
- Toda carga fica registrada em bronze._cargas (auditoria: arquivo, sha256, linhas, colunas achadas).
- Se uma coluna obrigatória do contrato não existir, a carga FALHA (schema drift).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import re
import unicodedata
from pathlib import Path

import duckdb
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string
from openpyxl.workbook.workbook import Workbook

from .contracts import CONTRATOS


class SchemaDriftError(RuntimeError):
    pass


def _norm(txt) -> str:
    t = unicodedata.normalize('NFKD', '' if txt is None else str(txt)).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]', '', t.lower())


def _texto(v) -> str | None:
    """Valor da célula -> texto cru (sem limpar)."""
    if v is None:
        return None
    if isinstance(v, bool):
        return str(v)
    if isinstance(v, dt.datetime):
        return v.strftime('%Y-%m-%d') if v.time() == dt.time() else v.isoformat(sep=' ')
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _ler_aba(ws, contrato: dict):
    """-> (linhas [(nº_linha, {coluna: texto})], colunas_encontradas, colunas_faltando)"""
    linhas_excel = [(i, row) for i, row in enumerate(ws.iter_rows(values_only=True), start=1)]
    cols = contrato['colunas']

    if contrato['modo'] == 'cabecalho':
        # cabeçalho = 1ª linha (entre as 5 primeiras) que tem a maioria das colunas do contrato
        melhor, idx_cab, mapa = 0, None, {}          # precisa reconhecer ao menos 1 coluna
        for i, row in linhas_excel[:5]:
            m = {}
            for j, h in enumerate(row):
                n = _norm(h)
                if not n:
                    continue
                for col, padroes in cols.items():
                    if col not in m and any(n.startswith(p) for p in padroes):
                        m[col] = j
                        break
            if len(m) > melhor:
                melhor, idx_cab, mapa = len(m), i, m
        faltando = [c for c in contrato.get('obrigatorias', []) if c not in mapa]
        if faltando:
            raise SchemaDriftError(f'[{contrato["aba"]}] colunas obrigatórias não encontradas: {faltando}')
        if idx_cab is None:
            raise SchemaDriftError(f'[{contrato["aba"]}] cabeçalho não encontrado nas 5 primeiras linhas')
        inicio = idx_cab + 1
    else:
        mapa = {col: column_index_from_string(letra) - 1 for letra, col in cols.items()}
        # pula título/cabeçalho: tudo até a linha cujo texto na col A contém "processo";
        # se não houver cabeçalho (aba "Alegações Finais"), pula só as linhas com < 3 células
        inicio = 1
        for i, row in linhas_excel[:5]:
            cheias = sum(c not in (None, '') for c in row)
            if cheias >= 3 and 'processo' in _norm(row[0] if row else None):
                inicio = i + 1
                break
        else:
            for i, row in linhas_excel[:5]:
                if sum(c not in (None, '') for c in row) >= 3:
                    inicio = i
                    break

    saida = []
    for i, row in linhas_excel:
        if i < inicio or not any(c not in (None, '') for c in row):
            continue
        saida.append((i, {col: _texto(row[j]) if j < len(row) else None for col, j in mapa.items()}))
    faltando_opc = [c for c in cols if c not in mapa] if contrato['modo'] == 'cabecalho' else []
    return saida, sorted(mapa), faltando_opc


def ingerir(con: duckdb.DuckDBPyConnection, arquivos: dict[str, Path], carga_id: str,
            data_referencia: dt.date | None = None) -> list[dict]:
    from .extract import sha256

    con.execute('CREATE SCHEMA IF NOT EXISTS bronze')
    con.execute("""
        CREATE TABLE IF NOT EXISTS bronze._cargas (
            carga_id VARCHAR, tabela VARCHAR, arquivo VARCHAR, aba VARCHAR, sha256 VARCHAR,
            linhas INTEGER, colunas_encontradas VARCHAR[], colunas_ausentes VARCHAR[], ingerido_em TIMESTAMP,
            data_referencia DATE)""")
    por_nome = {p.name: p for p in arquivos.values()}
    livros: dict[str, Workbook] = {}
    agora = dt.datetime.now().replace(microsecond=0)
    data_referencia = data_referencia or agora.date()
    relatorio = []

    for tabela, contrato in CONTRATOS.items():
        caminho = por_nome[contrato['arquivo']]
        if caminho.name not in livros:
            livros[caminho.name] = load_workbook(caminho, data_only=True, read_only=True)
        wb = livros[caminho.name]
        alvo = _norm(contrato['aba'])
        ws = next((w for w in wb.worksheets if _norm(w.title) == alvo), None)
        if ws is None:
            raise SchemaDriftError(f'aba "{contrato["aba"]}" não existe em {caminho.name}: {wb.sheetnames}')

        linhas, achadas, ausentes = _ler_aba(ws, contrato)
        colunas = list(contrato['colunas'].keys() if contrato['modo'] == 'cabecalho'
                       else contrato['colunas'].values())
        defs = ', '.join(f'"{c}" VARCHAR' for c in colunas)
        con.execute(f"""CREATE OR REPLACE TABLE bronze.{tabela} (
            {defs}, _arquivo VARCHAR, _aba VARCHAR, _linha INTEGER, _carga_id VARCHAR,
            _ingerido_em TIMESTAMP, _hash_linha VARCHAR, _data_referencia DATE)""")
        registros = []
        for n, vals in linhas:
            valores = [vals.get(c) for c in colunas]
            h = hashlib.md5('|'.join('' if v is None else v for v in valores).encode()).hexdigest()
            registros.append(valores + [caminho.name, ws.title, n, carga_id, agora, h, data_referencia])
        if registros:
            ph = ', '.join(['?'] * (len(colunas) + 7))
            con.executemany(f'INSERT INTO bronze.{tabela} VALUES ({ph})', registros)
        con.execute('INSERT INTO bronze._cargas VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [carga_id, tabela, caminho.name, ws.title, sha256(caminho), len(registros),
                     achadas, ausentes, agora, data_referencia])
        relatorio.append({'tabela': f'bronze.{tabela}', 'linhas': len(registros), 'colunas_ausentes': ausentes})

    for wb in livros.values():
        wb.close()
    return relatorio
