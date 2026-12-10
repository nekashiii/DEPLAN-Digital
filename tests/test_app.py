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
