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


def test_detalhes_e_mapa_servem_fatias_prontas(logado, app_mod, monkeypatch, tmp_path):
    """O pipeline grava as fatias comprimidas; o site só envia (gzip pronto, 304 quando nada mudou)."""
    import gzip
    import json
    import time

    from pipeline.export import _gravar_fatias, slug_sub
    detalhes = {'multas': [{'Nº Processo': '1', 'Subprefeitura': 'Sé'}, {'Nº Processo': '2', 'Subprefeitura': 'Lapa'},
                           {'Nº Processo': '3', 'Subprefeitura': 'Sé'}, {'Nº Processo': '4', 'Subprefeitura': None}],
                'notificados': [{'Nº SEI': 'x', 'Subprefeitura': 'Sé'}]}
    pontos = {'multas': [[-23.5, -46.6], None, [-23.6, -46.7], None], 'notificados': [None]}
    _gravar_fatias(tmp_path, detalhes, pontos)
    monkeypatch.setattr(app_mod, 'GOLD', tmp_path)
    assert app_mod._slug_sub('São Miguel') == slug_sub('São Miguel')     # site e pipeline nomeiam igual

    # categoria inteira, comprimida pelo pipeline
    r = logado.get('/dados/detalhes?cat=multas', headers={'Accept-Encoding': 'gzip'})
    assert r.headers['Content-Encoding'] == 'gzip'
    assert [x['Nº Processo'] for x in json.loads(gzip.decompress(r.data))] == ['1', '2', '3', '4']
    # a mesma versão de novo -> 304 sem corpo
    cond = {'Accept-Encoding': 'gzip', 'If-None-Match': r.headers['ETag']}
    r2 = logado.get('/dados/detalhes?cat=multas', headers=cond)
    assert r2.status_code == 304 and not r2.data
    # cliente sem gzip recebe JSON normal
    assert len(logado.get('/dados/detalhes?cat=multas').get_json()) == 4

    # painel do mapa: linhas e pontos da subprefeitura, alinhados
    m = logado.get('/dados/mapa?cat=multas&sub=Sé').get_json()
    assert [x['Nº Processo'] for x in m['linhas']] == ['1', '3'] and m['pontos'] == [[-23.5, -46.6], [-23.6, -46.7]]

    # pedidos estranhos não quebram nem escapam do diretório
    assert logado.get('/dados/detalhes?cat=nada').get_json() == []
    assert logado.get('/dados/detalhes?cat=../dados').get_json() == []
    assert logado.get('/dados/mapa?cat=multas&sub=Atlântida').get_json() == {'linhas': [], 'pontos': []}

    # publicação nova (outro diretório + ponteiro ATUAL) -> ETag muda e o conteúdo novo aparece
    time.sleep(0.01)
    _gravar_fatias(tmp_path, {'multas': detalhes['multas'][:1]}, {'multas': pontos['multas'][:1]})
    r3 = logado.get('/dados/detalhes?cat=multas', headers={'If-None-Match': r.headers['ETag']})
    assert r3.status_code == 200 and len(r3.get_json()) == 1


def test_json_pequeno_vai_com_gzip_e_304(logado, app_mod, monkeypatch, tmp_path):
    import gzip
    import json
    (tmp_path / 'dados.json').write_text(json.dumps({'notificados': 7}), encoding='utf-8')
    monkeypatch.setattr(app_mod, 'GOLD', tmp_path)
    r = logado.get('/dados/carregar', headers={'Accept-Encoding': 'gzip'})
    assert json.loads(gzip.decompress(r.data)) == {'notificados': 7}
    cond = {'Accept-Encoding': 'gzip', 'If-None-Match': r.headers['ETag']}
    assert logado.get('/dados/carregar', headers=cond).status_code == 304
    assert logado.get('/dados/carregar').get_json() == {'notificados': 7}
