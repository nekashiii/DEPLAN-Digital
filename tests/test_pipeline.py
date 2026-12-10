import json
import random

import duckdb
import pytest
from openpyxl import Workbook

from pipeline import geo
from pipeline.contracts import ARQ_HISHMP, ARQ_RESUMO
from pipeline.enrich_geo import geocodificar_simulado
from pipeline.generate_fake_data import gerar
from pipeline.ingest import SchemaDriftError, _texto, ingerir


# ---------------------------------------------------------------- unidades
def test_texto_da_celula_fica_cru():
    import datetime as dt
    assert _texto(dt.datetime(2025, 4, 9)) == '2025-04-09'
    assert _texto(12.0) == '12'
    assert _texto('\xa0R$ 1.234,56') == '\xa0R$ 1.234,56'     # bronze não limpa
    assert _texto(None) is None


def test_ponto_sorteado_cai_na_propria_subprefeitura():
    rng = random.Random(7)
    for sub in ('SE', 'PARELHEIROS', 'ITAQUERA', 'LAPA'):
        lat, lon = geo.ponto_aleatorio_em(sub, rng)
        assert geo.subprefeitura_do_ponto(lat, lon) == sub


def test_ponto_fora_de_sp():
    assert geo.subprefeitura_do_ponto(-22.9, -43.2) is None        # Rio de Janeiro


def test_geocoder_simulado_e_deterministico_e_falha_sem_numero():
    assert geocodificar_simulado('Rua X, 10') == geocodificar_simulado('rua  x,  10')
    assert geocodificar_simulado('Rua X, S/N') is None


# ---------------------------------------------------------------- bronze
@pytest.fixture(scope='module')
def planilhas(tmp_path_factory):
    d = tmp_path_factory.mktemp('raw')
    return gerar(d, seed=1)


def test_bronze_carrega_todas_as_abas(planilhas):
    con = duckdb.connect()
    rel = ingerir(con, planilhas, 'teste')
    assert len(rel) == 11
    principais = {'bronze.hishmp__construtora', 'bronze.hishmp__airbnb', 'bronze.resumo__multas_totais'}
    assert all(t['linhas'] > 0 for t in rel if t['tabela'] in principais)
    # o "Nº Processo" digitado na coluna H não se perde
    assert con.execute("SELECT count(*) FROM bronze.resumo__multas_canceladas "
                       "WHERE processo IS NULL AND processo_col_h IS NOT NULL").fetchone()[0] >= 1
    # aba sem cabeçalho: o título não vira linha de dado
    assert con.execute("SELECT count(*) FROM bronze.resumo__alegacoes_finais "
                       "WHERE processo LIKE 'PROCESSOS%'").fetchone()[0] == 0


def test_schema_drift_para_a_carga(planilhas, tmp_path):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Processos Construtora'
    ws.append(['STATUS', 'EMPRESA', 'HIS1', 'HIS2'])            # sem "N° SEI" e sem "HMP"
    ws.append(['X', 'Y', 1, 2])
    for nome in ('Processos Airbnb', 'Processos Dação'):
        wb.create_sheet(nome)
    quebrada = tmp_path / ARQ_HISHMP
    wb.save(quebrada)
    with pytest.raises(SchemaDriftError):
        ingerir(duckdb.connect(), {'resumo': planilhas['resumo'], 'hishmp': quebrada}, 'teste')


# ---------------------------------------------------------------- ponta a ponta
@pytest.mark.slow
def test_pipeline_ponta_a_ponta_publica_o_contrato_do_dashboard():
    from pipeline.run import main
    from pipeline.steps import GOLD
    assert main([]) == 0
    dados = json.loads((GOLD / 'dados.json').read_text(encoding='utf-8'))
    esperadas = {'notificados', 'his1', 'his2', 'hmp', 'unidFisc', 'airbnb', 'dacao', 'multasTotais', 'multadas',
                 'valorMultas', 'multasCobradas', 'multasCanceladas', 'alegFinais', 'recursoPrefeito', 'aguAJ',
                 'aguSmul', 'unidSmul', 'prazo15', 'mapa'}
    assert esperadas <= set(dados)
    assert set(dados['mapa']['cats']) == {'notificados', 'unidFisc', 'multas', 'airbnb', 'dacao'}
    detalhes = json.loads((GOLD / 'detalhes.json').read_text(encoding='utf-8'))
    pontos = json.loads((GOLD / 'pontos.json').read_text(encoding='utf-8'))
    assert {k: len(v) for k, v in detalhes.items()} == {k: len(v) for k, v in pontos.items()}
    assert len(detalhes['multas']) == dados['multasTotais']
    run = json.loads((GOLD / 'pipeline_run.json').read_text(encoding='utf-8'))
    assert run['status'] == 'sucesso'


def test_mundo_evolui_no_tempo(tmp_path):
    """A mesma semente em duas datas: o mundo é o mesmo, mas os processos andam de etapa."""
    import datetime as dt
    from openpyxl import load_workbook
    def multas(d):
        a = gerar(tmp_path / d, seed=3, data_referencia=dt.date.fromisoformat(d))
        ws = load_workbook(a['resumo'], read_only=True)['Multas Totais']
        return {str(r[0]).strip('\xa0 ').upper() for r in ws.iter_rows(min_row=3, values_only=True) if r[0]}
    antes, depois = multas('2025-06-01'), multas('2026-06-01')
    assert antes and len(depois) > len(antes)
    assert {s for s in antes if s.startswith('6014')} <= depois          # multa não "desaparece"


def test_backfill_gera_datas_em_ordem():
    import datetime as dt
    from pipeline.backfill import datas
    d = datas(dt.date(2026, 1, 1), dt.date(2026, 2, 1), 14)
    assert d == sorted(d) and d[0] == dt.date(2026, 1, 1) and d[-1] == dt.date(2026, 2, 1)


def test_carga_fora_de_ordem_e_barrada():
    """O snapshot só anda para frente: reprocessar o mesmo dia pode, voltar no tempo não."""
    import datetime as dt
    import duckdb
    from pipeline.steps import CargaForaDeOrdem, checar_ordem
    con = duckdb.connect()
    checar_ordem(con, '2026-01-10')                       # warehouse vazio: qualquer data serve
    con.execute('CREATE SCHEMA bronze; CREATE TABLE bronze._cargas (data_referencia DATE)')
    con.execute("INSERT INTO bronze._cargas VALUES ('2026-01-10')")
    checar_ordem(con, dt.date(2026, 1, 10))               # mesmo dia: idempotente
    checar_ordem(con, '2026-01-11')
    with pytest.raises(CargaForaDeOrdem):
        checar_ordem(con, '2026-01-09')
