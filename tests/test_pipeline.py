import json
import random

import duckdb
import pytest
from openpyxl import Workbook

from pipeline import geo
from pipeline.contracts import ARQ_HISHMP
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


def test_geocoder_simulado_e_deterministico():
    assert geocodificar_simulado('Rua X, 10') == geocodificar_simulado('rua  x,  10')


@pytest.mark.parametrize(('endereco', 'limpo'), [
    ('Rua Pio XII, S/N', 'Rua Pio XII'),
    ('Rua Pio XII, s/nº', 'Rua Pio XII'),
    ('Rua Pio XII S/N', 'Rua Pio XII'),
    ('Rua Pio XII, sem número', 'Rua Pio XII'),
    ('Rua Sena Madureira', 'Rua Sena Madureira'),       # "S...n" no nome da rua não é "sem número"
    ('Rua das Snakes, 12', 'Rua das Snakes, 12'),
])
def test_sem_numero_sai_antes_de_geocodificar(endereco, limpo):
    from pipeline.enrich_geo import limpar_para_geocodificar
    assert limpar_para_geocodificar(endereco) == limpo


def test_endereco_sem_numero_e_localizado_na_rua():
    # antes, todo "S/N" virava "não localizado"; a rua está no CSV de ruas reais, então cai sobre ela
    assert geocodificar_simulado('Avenida Dedo de Deus, S/N') == (-23.563487, -46.537562)


def test_falha_de_geocoding_e_retentada_depois_de_uns_dias(monkeypatch):
    import datetime as dt

    from pipeline import enrich_geo
    con = duckdb.connect()
    con.execute('CREATE SCHEMA bronze')
    for t, c in enrich_geo._FONTES:
        con.execute(f'CREATE TABLE bronze.{t} ("{c}" VARCHAR)')
    con.execute("INSERT INTO bronze.hishmp__construtora VALUES ('Rua Velha'), ('Rua Nova')")
    monkeypatch.setattr(enrich_geo, 'PROVEDORES', {'teste': lambda e: None})
    assert enrich_geo.enriquecer(con, 'teste')['novos_geocodificados'] == 2      # as duas falham
    assert enrich_geo.enriquecer(con, 'teste')['novos_geocodificados'] == 0      # falha recente: fica no cache
    dez_dias = dt.datetime.now() - dt.timedelta(days=10)
    con.execute("UPDATE geo.cache SET geocodificado_em = ? WHERE endereco = 'Rua Velha'", [dez_dias])
    monkeypatch.setattr(enrich_geo, 'PROVEDORES', {'teste': lambda e: (-23.55, -46.63)})
    r = enrich_geo.enriquecer(con, 'teste')
    assert (r['falhas_retentadas'], r['novos_geocodificados']) == (1, 1)         # só a antiga é tentada de novo
    assert con.execute("SELECT status FROM geo.cache WHERE endereco = 'Rua Velha'").fetchone() == ('ok',)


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


# ---------------------------------------------------------------- ruas reais (OpenStreetMap)
def _overpass_falso():
    """Resposta no formato do Overpass, com ruas sorteadas dentro de algumas subprefeituras."""
    import random

    from pipeline import geo
    rng, els = random.Random(1), []
    for i, sub in enumerate(['SE', 'PINHEIROS', 'MOOCA', 'LAPA'] * 5):
        lat, lon = geo.ponto_aleatorio_em(sub, rng)
        g = [{'lat': lat + k * 1e-4, 'lon': lon} for k in range(-1, 2)]
        # sem número no fim do nome: para o geocodificador "Rua X 3" é a "Rua X", imóvel 3
        nome = ['Alfa', 'Beta', 'Gama', 'Delta', 'Omega'][i // 4]
        els.append({'tags': {'name': f'Rua Teste {sub.title()} {nome}'}, 'geometry': g})
    els += [{'tags': {'name': 'Rua A'}, 'geometry': g},                      # genérica: fora
            {'tags': {'name': 'Viela Sete'}, 'geometry': g},                 # viela: fora
            {'tags': {'name': 'Rua Sem Saída'}, 'geometry': g},              # rótulo, não nome: fora
            {'tags': {'name': 'Rua Duplicada'}, 'geometry': els[0]['geometry']},   # nome em 2 subs: fora
            {'tags': {'name': 'rua duplicada'}, 'geometry': els[1]['geometry']}]   # (mesmo com outra caixa)
    return els


def test_selecao_de_ruas_osm_filtra_genericas_e_ambiguas():
    from pipeline.tools.baixar_ruas_osm import selecionar
    linhas = selecionar(_overpass_falso(), por_sub_n=3, seed=0)
    nomes = {rua['logradouro'] for rua in linhas}
    assert not {'Rua A', 'Viela Sete', 'Rua Sem Saída', 'Rua Duplicada', 'rua duplicada'} & nomes
    assert len(linhas) == 12                                   # 4 subprefeituras x 3
    assert all(rua['subprefeitura'] in {'SE', 'PINHEIROS', 'MOOCA', 'LAPA'} for rua in linhas)


def test_com_ruas_reais_o_endereco_cai_sobre_a_rua(tmp_path, monkeypatch):
    from pipeline import enrich_geo, geo
    from pipeline.generate_fake_data import Mundo
    from pipeline.tools.baixar_ruas_osm import gravar, selecionar
    csv = tmp_path / 'ruas.csv'
    gravar(selecionar(_overpass_falso(), por_sub_n=5, seed=0), csv)
    monkeypatch.setattr(geo, 'RUAS_CSV', csv)
    geo.ruas.cache_clear()
    geo._indice_ruas.cache_clear()
    try:
        reais = {r['logradouro'] for lista in geo.ruas().values() for r in lista}
        enderecos = [p['endereco'] for p in Mundo(seed=5).processos]
        sem_sn = [e for e in enderecos if 'S/N' not in e]
        # todo endereço é uma rua do CSV (às vezes abreviada: "R. ...") e não tem número de imóvel
        assert all(geo.chave_rua(e) in {geo.chave_rua(r) for r in reais} for e in sem_sn)
        assert not any(ch.isdigit() for e in sem_sn for ch in e.split(' ', 1)[0])
        e = next(e for e in sem_sn if e.startswith('R. ')) if any(e.startswith('R. ') for e in sem_sn) else sem_sn[0]
        ponto = enrich_geo.geocodificar_simulado(e)
        assert ponto is None or ponto == geo.ponto_da_rua(e)
    finally:
        geo.ruas.cache_clear()
        geo._indice_ruas.cache_clear()


def test_dbt_recusa_python_sem_suporte_com_mensagem_clara():
    from pipeline.steps import _checar_python_do_dbt
    _checar_python_do_dbt((3, 12))
    _checar_python_do_dbt((3, 13))
    for v in [(3, 11), (3, 15)]:
        with pytest.raises(RuntimeError, match=r'o dbt não roda no Python'):
            _checar_python_do_dbt(v)


# ---------------------------------------------------------------- bordas (endereço, cabeçalho)
@pytest.mark.parametrize(('endereco', 'chave'), [
    ('Rua X, 10', 'rua x'),
    ('rua  x,  10', 'rua x'),
    ('Rua X nº 12', 'rua x'),
    ('Rua X, S/N', 'rua x'),
    ('Av. Paulista 1000', 'avenida paulista'),
    ('Avenida Paulista, 1000 - apto 4', 'avenida paulista'),
    ('R. Nandiras', 'rua nandiras'),
    ('Rua 25 de Março', 'rua 25 de marco'),                 # número de data faz parte do nome
    ('R. 25 de Março 300', 'rua 25 de marco'),
    ('Rua 1 Itaquera', 'rua 1 itaquera'),                   # número logo depois do tipo também
    ('Praça 3', 'praca 3'),
    (None, ''),
])
def test_chave_rua_separa_o_nome_do_numero_do_imovel(endereco, chave):
    assert geo.chave_rua(endereco) == chave


def test_ruas_com_numero_no_nome_nao_viram_a_mesma_rua():
    # antes "Rua 1 de Maio" e "Rua 10 de Fevereiro" viravam a chave "rua" e uma levava o ponto da outra
    chaves = {geo.chave_rua(n) for n in ('Rua 1 de Maio', 'Rua 10 de Fevereiro', 'Avenida 23 de Maio', 'Rua')}
    assert len(chaves) == 4


def test_aba_sem_cabecalho_reconhecivel_e_schema_drift():
    from pipeline.ingest import _ler_aba
    ws = Workbook().active
    for linha in (['lixo', 'qualquer'], ['1', '2'], ['a', 'b']):
        ws.append(linha)
    contrato = {'modo': 'cabecalho', 'aba': 'Teste', 'colunas': {'sei': ['nsei']}}   # sem 'obrigatorias'
    with pytest.raises(SchemaDriftError, match='cabeçalho não encontrado'):
        _ler_aba(ws, contrato)


@pytest.mark.slow
def test_pipeline_e_deterministico():
    """Rodar duas vezes o mesmo dia publica exatamente os mesmos dados (idempotência)."""
    from pipeline.run import main
    from pipeline.steps import GOLD

    def publicado():
        return {f: json.loads((GOLD / f).read_text(encoding='utf-8')) for f in ('detalhes.json', 'pontos.json')}
    assert main([]) == 0
    primeiro = publicado()
    assert main(['--pular-extract']) == 0
    assert publicado() == primeiro


def test_carga_em_lote_preserva_o_texto_cru():
    import datetime as dt

    from pipeline.carga import inserir_em_lote
    con = duckdb.connect()
    con.execute('CREATE SCHEMA bronze; CREATE TABLE bronze.t (a VARCHAR, n INTEGER, x DOUBLE, d DATE, ts TIMESTAMP)')
    linhas = [['', 1, 1.5, dt.date(2026, 1, 2), dt.datetime(2026, 1, 2, 3, 4, 5)],
              [None, None, None, None, None],
              ['"aspas", vírgula\ne quebra', 2, 0.1, None, None],
              ['\xa0R$ 1.234,56', 3, -2.25, None, None],
              ['NULL', 4, None, None, None]]                     # a palavra NULL é texto, não nulo
    assert inserir_em_lote(con, 'bronze.t', linhas) == 5
    assert [list(r) for r in con.execute('SELECT * FROM bronze.t ORDER BY n NULLS FIRST').fetchall()] == \
        [linhas[1], linhas[0], linhas[2], linhas[3], linhas[4]]
    assert inserir_em_lote(con, 'bronze.t', []) == 0
    with pytest.raises(ValueError, match='colunas'):
        inserir_em_lote(con, 'bronze.t', [['só uma']])
