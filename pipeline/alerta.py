"""
Alerta único do pipeline: usado pelo CLI (Render, CI, backfill) e pelo callback de falha da DAG do Airflow.

Sempre registra no log. Se ALERTA_WEBHOOK_URL estiver definido, também envia {"text": ...}, formato aceito por
Slack (incoming webhook), Microsoft Teams (workflow "post to channel"), Google Chat e Mattermost.
Nunca levanta exceção: um alerta que falha não pode derrubar quem estava avisando de outra falha.
"""
from __future__ import annotations

import json
import logging
import os
import urllib.request

log = logging.getLogger('sehab.alerta')


def alertar(titulo: str, detalhes: str | None = None, url: str | None = None) -> bool:
    """Registra e, se houver webhook, envia. Devolve True se o webhook aceitou."""
    texto = f'[SEHAB] {titulo}' + (f'\n{detalhes}' if detalhes else '')
    log.error(texto)
    url = url or os.environ.get('ALERTA_WEBHOOK_URL')
    if not url:
        return False
    try:
        req = urllib.request.Request(url, data=json.dumps({'text': texto[:3500]}).encode(),
                                     headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(req, timeout=10) as r:
            return 200 <= r.status < 300
    except Exception as e:  # noqa: BLE001 - qualquer falha do webhook só vira log
        log.error('[SEHAB] não consegui enviar o alerta: %s', e)
        return False
