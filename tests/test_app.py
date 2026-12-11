"""Rotas do site com o cliente de testes do Flask (sem subir servidor nem rodar o pipeline)."""
import importlib
import io
import sys
from pathlib import Path

import pytest


@pytest.fixture(scope='module')
def app_mod():
    import os
    os.environ['RODAR_PIPELINE_NA_INICIALIZACAO'] = '0'
    os.environ.setdefault('DEMO_MODE', '1')
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
    mod = importlib.import_module('app')
    mod.app.config.update(TESTING=True)
    return mod


@pytest.fixture
def cliente(app_mod):
    return app_mod.app.test_client()


@pytest.fixture
def logado(cliente, app_mod):
    r = cliente.post('/login', data={'usuario': app_mod.DEMO_USUARIO, 'senha': app_mod.DEMO_SENHA})
    assert r.status_code == 302
    return cliente


def test_healthz_e_publico(cliente):
    assert cliente.get('/healthz').get_json()['ok'] is True


def test_rotas_protegidas_exigem_login(cliente):
    assert cliente.get('/dashboard').status_code == 302
    assert cliente.get('/dados/carregar').status_code == 401
    assert cliente.get('/api/pipeline').status_code == 401


def test_senha_errada_nao_entra(cliente, app_mod):
    r = cliente.post('/login', data={'usuario': app_mod.DEMO_USUARIO, 'senha': 'errada'})
    assert r.status_code == 200 and 'incorreta' in r.get_data(as_text=True)


@pytest.mark.parametrize(('arquivo', 'msg'), [
    (None, 'Nenhum arquivo'),
    ((io.BytesIO(b'PK\x03\x04'), ''), 'deve ser .xlsx'),            # sem nome: antes dava erro 500
    ((io.BytesIO(b'nao e zip'), 'planilha.xlsx'), 'não é um .xlsx'),
    ((io.BytesIO(b'PK'), 'planilha.csv'), 'deve ser .xlsx'),
])
def test_upload_recusa_arquivo_invalido(logado, arquivo, msg):
    dados = {} if arquivo is None else {'file': arquivo}
    r = logado.post('/prog/upload', data=dados, content_type='multipart/form-data')
    assert r.status_code == 400 and msg in r.get_json()['msg']


def test_configuracao_insegura_nao_sobe(app_mod):
    chave, Insegura = app_mod.chave_da_sessao, app_mod.ConfiguracaoInsegura
    assert chave(False, 'sharepoint', 'a' * 64) == 'a' * 64            # produção bem configurada
    assert len(chave(True, 'demo', None)) == 64                        # demo local: chave aleatória
    with pytest.raises(Insegura, match='login demo'):
        chave(True, 'sharepoint', 'a' * 64)                            # demo/demo + dados reais
    with pytest.raises(Insegura, match='SECRET_KEY'):
        chave(False, 'demo', None)
    with pytest.raises(Insegura, match='SECRET_KEY'):
        chave(False, 'local', 'troque-por-um-valor-aleatorio')         # valor do .env.example


def test_healthz_avisa_painel_parado(cliente, app_mod, monkeypatch, tmp_path):
    import json
    import os
    import time
    (tmp_path / 'dados.json').write_text('{}')
    (tmp_path / 'pipeline_run.json').write_text(json.dumps({'status': 'falha', 'fim': 'x', 'data_referencia': 'y'}))
    tres_dias = time.time() - 72 * 3600
    os.utime(tmp_path / 'dados.json', (tres_dias, tres_dias))
    monkeypatch.setattr(app_mod, 'GOLD', tmp_path)

    monkeypatch.setenv('GOLD_MAX_HORAS', '0')         # desligado: só informa
    r = cliente.get('/healthz')
    assert r.status_code == 200 and r.get_json()['ultima_execucao']['status'] == 'falha'

    monkeypatch.setenv('GOLD_MAX_HORAS', '48')        # ligado: 72 h > 48 h -> 503 para o monitor de uptime
    r = cliente.get('/healthz')
    assert r.status_code == 503 and r.get_json()['ok'] is False and '48' in r.get_json()['motivo']

    monkeypatch.setenv('GOLD_MAX_HORAS', '100')
    assert cliente.get('/healthz').status_code == 200


def test_detalhes_por_fatia_com_gzip_e_304(logado, app_mod, monkeypatch, tmp_path):
    import gzip
    import json
    detalhes = {'multas': [{'Nº Processo': '1', 'Subprefeitura': 'Sé'}, {'Nº Processo': '2', 'Subprefeitura': 'Lapa'},
                           {'Nº Processo': '3', 'Subprefeitura': 'Sé'}],
                'notificados': [{'Nº SEI': 'x', 'Subprefeitura': 'Sé'}]}
    pontos = {'multas': [[-23.5, -46.6], None, [-23.6, -46.7]], 'notificados': [None]}
    (tmp_path / 'detalhes.json').write_text(json.dumps(detalhes), encoding='utf-8')
    (tmp_path / 'pontos.json').write_text(json.dumps(pontos), encoding='utf-8')
    monkeypatch.setattr(app_mod, 'GOLD', tmp_path)

    # só a categoria pedida, e comprimida quando o navegador aceita gzip
    r = logado.get('/dados/detalhes?cat=multas', headers={'Accept-Encoding': 'gzip'})
    assert r.headers['Content-Encoding'] == 'gzip'
    assert [x['Nº Processo'] for x in json.loads(gzip.decompress(r.data))] == ['1', '2', '3']

    # a mesma versão de novo -> 304 sem corpo
    r2 = logado.get('/dados/detalhes?cat=multas', headers={'If-None-Match': r.headers['ETag']})
    assert r2.status_code == 304 and not r2.data

    # subprefeitura: pontos continuam alinhados com as linhas
    linhas = logado.get('/dados/detalhes?cat=multas&sub=Sé').get_json()
    pts = logado.get('/dados/pontos?cat=multas&sub=Sé').get_json()
    assert [x['Nº Processo'] for x in linhas] == ['1', '3'] and pts == [[-23.5, -46.6], [-23.6, -46.7]]

    # categoria que não existe -> lista vazia; sem parâmetro -> tudo (compatibilidade)
    assert logado.get('/dados/detalhes?cat=nada').get_json() == []
    assert set(logado.get('/dados/detalhes').get_json()) == {'multas', 'notificados'}

    # publicação nova (arquivo regravado) -> ETag muda e o conteúdo novo aparece
    import os
    import time
    detalhes['multas'] = detalhes['multas'][:1]
    (tmp_path / 'detalhes.json').write_text(json.dumps(detalhes), encoding='utf-8')
    futuro = time.time() + 5
    os.utime(tmp_path / 'detalhes.json', (futuro, futuro))
    r3 = logado.get('/dados/detalhes?cat=multas', headers={'If-None-Match': r.headers['ETag']})
    assert r3.status_code == 200 and len(r3.get_json()) == 1
