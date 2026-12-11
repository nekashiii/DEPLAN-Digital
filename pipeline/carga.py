"""
Carga em lote no DuckDB sem pandas/pyarrow.

`executemany('INSERT ...')` no DuckDB insere uma linha por vez (~300 linhas/s medido aqui), e virou o gargalo do
bronze no benchmark de volume. Aqui as linhas vão para um CSV temporário e entram com um único `read_csv`
(~40 mil linhas/s), usando os tipos declarados na própria tabela de destino.

O bronze guarda texto cru, então vazio ('') e ausente (NULL) são coisas diferentes: o NULL vai como um marcador
que não aparece em planilha, e todo campo vai entre aspas (vírgula, aspas e quebra de linha no texto sobrevivem).
"""
from __future__ import annotations

import csv
import os
import tempfile
from collections.abc import Iterable, Sequence
from typing import Any

import duckdb

NULO = '\x1fNULO\x1f'


def inserir_em_lote(con: duckdb.DuckDBPyConnection, tabela: str, linhas: Iterable[Sequence[Any]]) -> int:
    """Insere `linhas` (na ordem das colunas da tabela) e devolve quantas foram inseridas."""
    esquema, _, nome = tabela.rpartition('.')
    tipos = con.execute(
        'SELECT column_name, data_type FROM information_schema.columns '
        'WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position',
        [esquema or 'main', nome]).fetchall()
    if not tipos:
        raise ValueError(f'tabela {tabela} não existe')

    fd, caminho = tempfile.mkstemp(prefix='sehab-carga-', suffix='.csv')
    try:
        n = 0
        with os.fdopen(fd, 'w', encoding='utf-8', newline='') as f:
            w = csv.writer(f, quoting=csv.QUOTE_ALL, lineterminator='\n')
            for linha in linhas:
                if len(linha) != len(tipos):
                    raise ValueError(f'{tabela}: linha com {len(linha)} valores, a tabela tem {len(tipos)} colunas')
                w.writerow([NULO if v is None else v for v in linha])
                n += 1
        if n:
            # auto_detect=false: sem isso o sniffer vê "31/03/2026" no texto cru e aplica dd/mm/aaaa às datas ISO.
            # Tudo entra como texto e o CAST converte (ISO).
            colunas = ', '.join(f"'c{i}': 'VARCHAR'" for i in range(len(tipos)))
            casts = ', '.join(f'CAST(c{i} AS {t})' for i, (_, t) in enumerate(tipos))
            con.execute(f"""INSERT INTO {tabela} SELECT {casts} FROM read_csv(?, header = false, quote = '"',
                            escape = '"', nullstr = ?, columns = {{{colunas}}}, new_line = '\\n',
                            strict_mode = true, auto_detect = false)""", [caminho, NULO])
        return n
    finally:
        os.remove(caminho)
