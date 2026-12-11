"""
Testes de fumaça do front num navegador de verdade (Playwright).

Sobem o site num subprocesso, lendo a camada gold já publicada, e conferem o que um usuário veria:
login, painéis renderizados, drill-down abrindo com registros e nenhum erro de JavaScript.

    pytest -m e2e --browser chromium            # CI (depois de `playwright install chromium`)
    pytest -m e2e --browser-channel msedge      # local, usando o Edge instalado
"""
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

pytestmark = pytest.mark.e2e
RAIZ = Path(__file__).resolve().parents[1]


@pytest.fixture(scope='module')
def site():
    if not (RAIZ / 'data' / 'gold' / 'dados.json').exists():
        pytest.skip('camada gold não publicada: rode `python -m pipeline.run` antes')
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        porta = s.getsockname()[1]
    env = {**os.environ, 'PORT': str(porta), 'DEMO_MODE': '1', 'FONTE': 'demo',
           'RODAR_PIPELINE_NA_INICIALIZACAO': '0', 'PIPELINE_INTERVALO_MIN': '0'}
    proc = subprocess.Popen([sys.executable, str(RAIZ / 'app' / 'app.py')], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f'http://127.0.0.1:{porta}'
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(url + '/healthz', timeout=1)
                break
            except OSError:
                time.sleep(0.5)
        else:
            pytest.fail('o site não subiu em 30 s')
        yield url
    finally:
        proc.terminate()
        proc.wait(timeout=10)


@pytest.fixture
def logado(page, site):
    """Página logada como demo, registrando qualquer erro de JS ou de rede para o teste conferir."""
    erros: list[str] = []
    page.on('pageerror', lambda e: erros.append(f'pageerror: {e}'))
    page.on('console', lambda m: m.type == 'error' and erros.append(f'console: {m.text}'))
    page.on('response', lambda r: r.status >= 400 and not r.url.endswith('favicon.ico')
            and erros.append(f'HTTP {r.status} {r.url}'))
    page.goto(site + '/login')
    page.fill('[name=usuario]', 'demo')
    page.fill('[name=senha]', 'demo')
    page.click('button[type=submit], input[type=submit]')
    page.wait_for_url('**/selecionar')
    page.erros = erros
    return page


def test_dashboard_fiscalizacao_renderiza_e_drill_down_abre(logado, site):
    page = logado
    page.goto(site + '/dashboard')
    kpi = page.locator('#val-notificados')
    kpi.filter(has_text='0').or_(kpi.filter(has_text='1')).first.wait_for(timeout=15_000)
    assert page.locator('#val-notificados').inner_text().strip() not in ('', '0', '—', '-')
    assert page.locator('#mp-map svg path, #mp-map path').count() >= 30          # 32 subprefeituras no mapa

    page.click('#val-notificados')
    page.wait_for_selector('#dd-overlay.on', timeout=10_000)
    page.wait_for_selector('#dd-body table tbody tr', timeout=15_000)
    assert page.locator('#dd-body table tbody tr').count() > 0
    page.keyboard.press('Escape')
    page.wait_for_selector('#dd-overlay:not(.on)', state='attached')
    assert page.erros == []


def test_dashboard_prog_renderiza_graficos(logado, site):
    page = logado
    page.goto(site + '/prog/')
    page.wait_for_function("document.querySelectorAll('canvas').length >= 1", timeout=20_000)
    page.wait_for_timeout(1500)                                                    # planilha carrega via fetch
    assert page.locator('canvas').count() >= 1
    assert page.erros == []


def test_paginas_estaticas_carregam_css_e_js(logado, site):
    page = logado
    for caminho, recurso in (('/dashboard', 'css/dashboard.css'), ('/prog/', 'js/prog_dashboard.js')):
        with page.expect_response(lambda r, rec=recurso: r.url.endswith(rec)) as resp:
            page.goto(site + caminho)
        assert resp.value.status in (200, 304)
    assert page.erros == []
