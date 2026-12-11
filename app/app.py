"""
SEHAB Platform — servidor web (Flask).

Telas: login -> seleção -> Dashboard Fiscalização HIS/HMP | Dashboard PROG | Pipeline de dados.
O dashboard de Fiscalização só LÊ a camada gold publicada pelo pipeline (data/gold/*.json);
quem calcula os números é o pipeline (pipeline/run.py), não o servidor.

    python app/app.py            # http://localhost:5000  (demo: usuário "demo")
"""
from __future__ import annotations

import contextlib
import gzip
import hashlib
import json
import os
import queue
import secrets
import subprocess
import sys
import threading
import time
import uuid
from functools import wraps
from pathlib import Path

from flask import Flask, Response, jsonify, redirect, render_template, request, send_file, session, url_for
from werkzeug.security import check_password_hash

RAIZ = Path(__file__).resolve().parents[1]
GOLD = Path(os.environ.get('SEHAB_HOME', RAIZ)) / 'data' / 'gold'   # mesma regra do pipeline (pipeline/steps.py)
PROG_DIR = RAIZ / 'data' / 'prog'
PROG_DEMO = PROG_DIR / 'planilha_demo.xlsx'
PROG_SESSOES = PROG_DIR / 'sessoes'
USERS_FILE = RAIZ / 'users.json'

try:
    from dotenv import load_dotenv
    load_dotenv(RAIZ / '.env')
except ImportError:
    pass

DEMO = os.environ.get('DEMO_MODE', '1') == '1'
DEMO_USUARIO = os.environ.get('DEMO_USUARIO', 'demo')
DEMO_SENHA = os.environ.get('DEMO_SENHA', 'demo')
INTERVALO_PIPELINE_MIN = int(os.environ.get('PIPELINE_INTERVALO_MIN', '0'))   # 0 = não reprocessa sozinho
MAX_TENTATIVAS = 5
_CHAVES_DE_EXEMPLO = {'troque-por-um-valor-aleatorio', 'changeme', 'secret', 'dev'}


class ConfiguracaoInsegura(RuntimeError):
    """Combinação de variáveis de ambiente que exporia dados ou sessões: o servidor não sobe."""


def chave_da_sessao(demo: bool, fonte: str, secret_key: str | None) -> str:
    """Valida a configuração e devolve a SECRET_KEY a usar.

    - Acesso demo (demo/demo) nunca convive com dados reais (FONTE=sharepoint|local).
    - Fora do demo, SECRET_KEY é obrigatória e não pode ser a de exemplo do .env.example.
    - No demo sem SECRET_KEY, gera uma aleatória (as sessões caem a cada reinício; serve para rodar local).
    """
    if demo and fonte.lower() != 'demo':
        raise ConfiguracaoInsegura(f'DEMO_MODE=1 com FONTE={fonte}: o login demo daria acesso a dados reais. '
                                   'Use DEMO_MODE=0 (e usuários do users.json) ou FONTE=demo.')
    if secret_key and secret_key not in _CHAVES_DE_EXEMPLO:
        return secret_key
    if not demo:
        raise ConfiguracaoInsegura('SECRET_KEY ausente ou com o valor de exemplo. Gere uma com: '
                                   'python -c "import secrets; print(secrets.token_hex(32))"')
    print('[app] aviso: sem SECRET_KEY, usando uma chave aleatória (sessões caem a cada reinício)', file=sys.stderr)
    return secrets.token_hex(32)


app = Flask(__name__, template_folder='templates')
app.secret_key = chave_da_sessao(DEMO, os.environ.get('FONTE', 'demo'), os.environ.get('SECRET_KEY'))
app.config.update(MAX_CONTENT_LENGTH=25 * 1024 * 1024, SESSION_COOKIE_HTTPONLY=True,
                  SESSION_COOKIE_SAMESITE='Lax', TEMPLATES_AUTO_RELOAD=True)


# ------------------------------------------------------------------ usuários
def load_users() -> dict:
    """users.json (fora do Git) com hash scrypt/pbkdf2. Gere com: python app/gerenciar_usuarios.py"""
    if USERS_FILE.exists():
        try:
            return json.loads(USERS_FILE.read_text(encoding='utf-8'))
        except json.JSONDecodeError:
            return {}
    return {}


def save_users(users: dict) -> None:
    with contextlib.suppress(OSError):   # disco somente-leitura (ex.: Render free): segue sem persistir tentativas
        USERS_FILE.write_text(json.dumps(users, indent=2, ensure_ascii=False), encoding='utf-8')


def autenticar(usuario: str, senha: str) -> tuple[dict | None, str | None]:
    u = usuario.strip().lower()
    if DEMO and u == DEMO_USUARIO.lower():
        if secrets.compare_digest(senha, DEMO_SENHA):
            return {'email': 'demo@portfolio.dev', 'nome': 'Visitante'}, None
        return None, 'Senha incorreta.'
    users = load_users()
    email = next((e for e, d in users.items() if u in (d.get('matricula', '').lower(), e.lower())), None)
    if email is None:
        return None, 'Usuário não encontrado.'
    user = users[email]
    if user.get('bloqueado'):
        return None, 'Conta bloqueada após muitas tentativas. Fale com o administrador.'
    if check_password_hash(user['senha'], senha):
        user['tentativas'] = 0
        save_users(users)
        return {'email': email, 'nome': user.get('nome', email)}, None
    user['tentativas'] = user.get('tentativas', 0) + 1
    user['bloqueado'] = user['tentativas'] >= MAX_TENTATIVAS
    save_users(users)
    restantes = MAX_TENTATIVAS - user['tentativas']
    return None, ('Conta bloqueada após 5 tentativas.' if restantes <= 0
                  else f'Senha incorreta. Você ainda tem {restantes} tentativa(s).')


def login_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        if 'usuario' not in session:
            return redirect(url_for('login'))
        return f(*a, **kw)
    return wrapper


def api_login_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        if 'usuario' not in session:
            return jsonify({'erro': 'Não autenticado'}), 401
        return f(*a, **kw)
    return wrapper


# ------------------------------------------------------------------ eventos (SSE)
_clientes: list[tuple[str | None, queue.Queue]] = []   # (sid da sessão, fila)
_clientes_lock = threading.Lock()


def _broadcast(evento: str, dados: dict, sid: str | None = None) -> None:
    """Envia para todos (sid=None) ou só para as abas de uma sessão (upload na demo)."""
    msg = f'event: {evento}\ndata: {json.dumps(dados)}\n\n'
    with _clientes_lock:
        for dono, q in list(_clientes):
            if sid is None or dono == sid:
                try:
                    q.put_nowait(msg)
                except queue.Full:
                    _clientes.remove((dono, q))


# ------------------------------------------------------------------ pipeline
_pipeline_lock = threading.Lock()


def rodar_pipeline() -> bool:
    with _pipeline_lock:
        r = subprocess.run([sys.executable, '-m', 'pipeline.run'], cwd=RAIZ)
    if r.returncode == 0:
        _broadcast('nova_planilha', {'msg': 'Dados atualizados pelo pipeline'})
    return r.returncode == 0


def _loop_pipeline() -> None:
    while True:
        time.sleep(INTERVALO_PIPELINE_MIN * 60)
        rodar_pipeline()


# ------------------------------------------------------------------ camada gold: entrega
# O pipeline publica a gold já fatiada e comprimida (data/gold/fatias/, ver pipeline/export.py), então o site só
# ENVIA arquivos: não faz parse nem gzip de nada grande. Isso importa no Render grátis (0,1 CPU), onde fazer o
# parse de 14 MB por requisição travava o servidor. ETag + no-cache: o navegador guarda e recebe 304 se nada mudou.
_pequenos: dict[tuple[str, int], tuple[bytes, bytes]] = {}
_pequenos_lock = threading.Lock()


def _slug_sub(sub: str) -> str:
    """Mesma regra de pipeline/export.py:slug_sub (há teste garantindo que as duas batem)."""
    return hashlib.sha1(sub.encode('utf-8')).hexdigest()[:12]


def _fatias() -> Path:
    """Diretório da versão publicada (o pipeline troca o ponteiro fatias/ATUAL de forma atômica)."""
    try:
        return GOLD / 'fatias' / (GOLD / 'fatias' / 'ATUAL').read_text(encoding='utf-8').strip()
    except OSError:
        return GOLD / 'fatias' / '_inexistente'


def _cabecalhos_cache(r: Response) -> Response:
    r.headers['Cache-Control'] = 'private, no-cache'
    r.headers['Vary'] = 'Accept-Encoding'
    return r


def _aceita_gzip() -> bool:
    return 'gzip' in request.headers.get('Accept-Encoding', '')


def _enviar_gz(caminho: Path, vazio: str = '[]'):
    """Envia um .json.gz pronto (com 304 automático). Cliente sem gzip (raro) recebe descomprimido."""
    if not caminho.is_file():
        return Response(vazio, mimetype='application/json')
    if not _aceita_gzip():
        return _cabecalhos_cache(Response(gzip.decompress(caminho.read_bytes()), mimetype='application/json'))
    r = send_file(caminho, mimetype='application/json', conditional=True, etag=True, max_age=0)
    r.headers['Content-Encoding'] = 'gzip'
    return _cabecalhos_cache(r)


def _json_gold(nome: str):
    """JSON inteiro da gold. Os pequenos (dados.json, pipeline_run.json) vão com gzip feito uma vez por publicação;
    detalhes.json e pontos.json inteiros só existem por compatibilidade e vão como estão, sem processar."""
    p = GOLD / nome
    if not p.is_file():
        return jsonify({}), 200
    st = p.stat()
    if st.st_size > 2_000_000 or not _aceita_gzip():
        return _cabecalhos_cache(send_file(p, mimetype='application/json', conditional=True, etag=True, max_age=0))
    chave = (nome, st.st_mtime_ns)
    with _pequenos_lock:
        pronto = _pequenos.get(chave)
    if pronto is None:
        corpo = p.read_bytes()
        pronto = (hashlib.sha1(corpo).hexdigest()[:20].encode(), gzip.compress(corpo, 6))
        with _pequenos_lock:
            for k in [k for k in _pequenos if k[0] == nome]:
                del _pequenos[k]
            _pequenos[chave] = pronto
    etag, comprimido = pronto[0].decode(), pronto[1]
    if request.if_none_match.contains(etag):
        r = Response(status=304)
    else:
        r = Response(comprimido, mimetype='application/json')
        r.headers['Content-Encoding'] = 'gzip'
    r.set_etag(etag)
    return _cabecalhos_cache(r)


# ------------------------------------------------------------------ rotas: acesso
@app.route('/', methods=['GET', 'POST'])
@app.route('/login', methods=['GET', 'POST'])
def login():
    if 'usuario' in session:
        return redirect(url_for('selecionar'))
    erro = None
    if request.method == 'POST':
        user, erro = autenticar(request.form.get('usuario', ''), request.form.get('senha', ''))
        if user:
            session.clear()
            session.update(usuario=user['email'], nome=user['nome'], sid=uuid.uuid4().hex)
            return redirect(url_for('selecionar'))
    demo = {'usuario': DEMO_USUARIO, 'senha': DEMO_SENHA} if DEMO else None
    return render_template('login.html', erro=erro, msg=request.args.get('msg'), demo=demo)


@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


@app.route('/selecionar')
@login_required
def selecionar():
    return render_template('selecionar.html', nome=session.get('nome', 'Visitante'))


# ------------------------------------------------------------------ rotas: Fiscalização
@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html', nome=session.get('nome'), email=session.get('usuario'))


@app.route('/dados/carregar')
@api_login_required
def dados_carregar():
    return _json_gold('dados.json')


@app.route('/dados/detalhes')
@api_login_required
def dados_detalhes():
    """Sem parâmetros: tudo (compatibilidade). Com ?cat=notificados: só a categoria que a tabela vai mostrar."""
    cat = request.args.get('cat')
    if not cat:
        return _json_gold('detalhes.json')
    if not cat.isalnum():
        return jsonify([]), 200
    return _enviar_gz(_fatias() / 'detalhes' / f'{cat}.json.gz')


@app.route('/dados/pontos')
@api_login_required
def dados_pontos():
    return _json_gold('pontos.json')


@app.route('/dados/mapa')
@api_login_required
def dados_mapa():
    """Linhas + pontos de uma categoria numa subprefeitura (painel lateral do mapa)."""
    cat, sub = request.args.get('cat', ''), request.args.get('sub', '')
    if not cat.isalnum() or not sub:
        return jsonify({'linhas': [], 'pontos': []}), 200
    return _enviar_gz(_fatias() / 'mapa' / cat / f'{_slug_sub(sub)}.json.gz', vazio='{"linhas":[],"pontos":[]}')


# ------------------------------------------------------------------ rotas: Pipeline
@app.route('/pipeline')
@login_required
def pipeline_page():
    return render_template('pipeline.html')


@app.route('/api/pipeline')
@api_login_required
def pipeline_api():
    return _json_gold('pipeline_run.json')


# ------------------------------------------------------------------ rotas: PROG
def _planilha_prog() -> Path:
    """Na demo, cada visitante vê a própria planilha enviada; sem upload, a planilha demo."""
    if DEMO:
        p = PROG_SESSOES / f'{session.get("sid", "x")}.xlsx'
        return p if p.exists() else PROG_DEMO
    p = PROG_DIR / 'planilha_atual.xlsx'
    return p if p.exists() else PROG_DEMO


@app.route('/prog/')
@login_required
def prog_dashboard():
    return render_template('prog_dashboard.html')


@app.route('/prog/upload', methods=['POST'])
@login_required
def prog_upload():
    f = request.files.get('file')
    if f is None:
        return jsonify({'ok': False, 'msg': 'Nenhum arquivo enviado.'}), 400
    if not (f.filename or '').lower().endswith('.xlsx'):
        return jsonify({'ok': False, 'msg': 'Arquivo deve ser .xlsx.'}), 400
    cabeca = f.stream.read(2)
    f.stream.seek(0)
    if cabeca != b'PK':
        return jsonify({'ok': False, 'msg': 'Arquivo não é um .xlsx válido.'}), 400
    destino = (PROG_SESSOES / f'{session["sid"]}.xlsx') if DEMO else (PROG_DIR / 'planilha_atual.xlsx')
    destino.parent.mkdir(parents=True, exist_ok=True)
    f.save(destino)
    ts = time.strftime('%d/%m/%Y %H:%M:%S')
    _broadcast('nova_planilha', {'nome': f.filename, 'ts': ts, 'msg': f'Planilha atualizada às {ts}'},
               sid=session['sid'] if DEMO else None)
    return jsonify({'ok': True, 'msg': f'Planilha recebida às {ts}'})


@app.route('/prog/planilha')
@login_required
def prog_download_planilha():
    p = _planilha_prog()
    if not p.exists():
        return 'Nenhuma planilha carregada ainda.', 404
    return send_file(p, mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


@app.route('/prog/status')
@login_required
def prog_status():
    p = _planilha_prog()
    if p.exists():
        return jsonify({'disponivel': True,
                        'atualizada_em': time.strftime('%d/%m/%Y %H:%M:%S', time.localtime(p.stat().st_mtime))})
    return jsonify({'disponivel': False})


@app.route('/prog/events')
def prog_events():
    if 'usuario' not in session:
        return Response('Não autenticado', status=401)
    q: queue.Queue = queue.Queue(maxsize=10)
    item = (session.get('sid'), q)
    with _clientes_lock:
        _clientes.append(item)

    def stream():
        yield 'event: ping\ndata: {}\n\n'
        try:
            while True:
                try:
                    yield q.get(timeout=25)
                except queue.Empty:
                    yield 'event: ping\ndata: {}\n\n'
        finally:
            with _clientes_lock:
                if item in _clientes:
                    _clientes.remove(item)

    return Response(stream(), mimetype='text/event-stream',
                    headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})


@app.route('/healthz')
def healthz():
    """Para monitor de uptime. Com GOLD_MAX_HORAS > 0, responde 503 se o painel não é atualizado há mais que isso
    (pipeline parado ou falhando): o site continua no ar, mas mostrando dados velhos.

    A idade vem do dados.json, que só é gravado quando a publicação dá certo; uma carga que falha não o toca
    (e aparece em `ultima_execucao`)."""
    dados = GOLD / 'dados.json'
    info: dict = {'ok': True, 'gold': dados.exists()}
    if dados.exists():
        idade = (time.time() - dados.stat().st_mtime) / 3600
        info['horas_desde_a_publicacao'] = round(idade, 1)
    run = GOLD / 'pipeline_run.json'
    if run.exists():
        try:
            r = json.loads(run.read_text(encoding='utf-8'))
            info['ultima_execucao'] = {k: r.get(k) for k in ('status', 'fim', 'data_referencia')}
        except (ValueError, OSError):
            info['ultima_execucao'] = {'status': 'ilegível'}
    limite = float(os.environ.get('GOLD_MAX_HORAS', '0'))
    if limite > 0 and info.get('horas_desde_a_publicacao', float('inf')) > limite:
        info.update(ok=False, motivo=f'painel sem atualização há mais de {limite:g} h')
        return jsonify(info), 503
    return jsonify(info)


# ------------------------------------------------------------------ inicialização
def iniciar() -> None:
    if os.environ.get('RODAR_PIPELINE_NA_INICIALIZACAO', '1') == '1' and not (GOLD / 'dados.json').exists():
        print('[app] camada gold não encontrada: rodando o pipeline uma vez...')
        rodar_pipeline()
    if INTERVALO_PIPELINE_MIN > 0:
        threading.Thread(target=_loop_pipeline, daemon=True).start()


iniciar()

if __name__ == '__main__':
    porta = int(os.environ.get('PORT', 5000))
    print(f'  SEHAB Platform  ->  http://localhost:{porta}   (demo: {DEMO_USUARIO} / {DEMO_SENHA})')
    app.run(host='0.0.0.0', port=porta, debug=False, threaded=True)
