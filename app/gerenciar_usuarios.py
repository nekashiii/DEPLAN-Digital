"""
Cria/atualiza usuários do users.json (fora do Git) com senha em hash (werkzeug/scrypt).

    python app/gerenciar_usuarios.py adicionar maria@exemplo.com "Maria" x123456
    python app/gerenciar_usuarios.py desbloquear x123456
"""
import getpass
import json
import sys
from pathlib import Path

from werkzeug.security import generate_password_hash

ARQ = Path(__file__).resolve().parents[1] / 'users.json'


def carregar():
    return json.loads(ARQ.read_text(encoding='utf-8')) if ARQ.exists() else {}


def salvar(u):
    ARQ.write_text(json.dumps(u, indent=2, ensure_ascii=False), encoding='utf-8')


def main(args):
    users = carregar()
    if len(args) == 4 and args[0] == 'adicionar':
        _, email, nome, matricula = args
        senha = getpass.getpass('Senha: ')
        users[email] = {'matricula': matricula, 'nome': nome, 'email': email,
                        'senha': generate_password_hash(senha), 'tentativas': 0, 'bloqueado': False}
        salvar(users)
        print(f'ok: {email}')
    elif len(args) == 2 and args[0] == 'desbloquear':
        for d in users.values():
            if args[1] in (d.get('matricula'), d.get('email')):
                d.update(tentativas=0, bloqueado=False)
        salvar(users)
        print('ok')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
