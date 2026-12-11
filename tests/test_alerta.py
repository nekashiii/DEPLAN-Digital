"""Alerta por webhook: o corpo chega no formato {"text": ...} e falha de rede não derruba quem chamou."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from pipeline.alerta import alertar


@pytest.fixture
def webhook():
    recebidos: list[dict] = []

    class H(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802
            recebidos.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
            self.send_response(200)
            self.end_headers()

        def log_message(self, *a):
            pass

    srv = HTTPServer(('127.0.0.1', 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f'http://127.0.0.1:{srv.server_port}/hook', recebidos
    srv.shutdown()


def test_envia_texto_para_o_webhook(webhook):
    url, recebidos = webhook
    assert alertar('pipeline falhou', 'detalhe', url=url) is True
    assert recebidos == [{'text': '[SEHAB] pipeline falhou\ndetalhe'}]


def test_sem_webhook_so_registra_no_log(monkeypatch, caplog):
    monkeypatch.delenv('ALERTA_WEBHOOK_URL', raising=False)
    assert alertar('teste') is False
    assert '[SEHAB] teste' in caplog.text


def test_webhook_fora_do_ar_nao_levanta_excecao():
    assert alertar('teste', url='http://127.0.0.1:9/nada') is False
