"""
Gerador das planilhas FICTÍCIAS usadas na demo.

Reproduz a ESTRUTURA e a SUJEIRA das duas planilhas reais da fiscalização
("Planilha Resumo Fiscalização" e "Fiscalização HIS e HMP"), mas nenhum valor é real:
empresas, CNPJs, endereços, contribuintes e processos são inventados.

O "mundo" fictício tem LINHA DO TEMPO: cada processo é notificado numa data e depois anda
pelas etapas do fluxo sancionatório (prazo de 15 dias -> cálculo da multa -> multa -> cobrança,
cancelamento, alegações finais ou recurso). `gerar(..., data_referencia=D)` devolve as planilhas
COMO ELAS ESTARIAM NO DIA D. Rodando várias datas em sequência, o pipeline vê os processos
mudarem de aba, e é isso que os snapshots do dbt registram.

Sujeira reproduzida de propósito (é ela que a camada silver precisa limpar):
  - linha de título acima do cabeçalho; uma aba sem cabeçalho nenhum
  - datas em 3 formatos (data do Excel, "dd/mm/aaaa" e "m/d/aaaa" em texto)
  - valores em número, em texto "R$ 1.234,56" e "#REF!"
  - espaços invisíveis (\\xa0), caixa alta/baixa misturada, nome da mesma empresa escrito de 2 jeitos
  - linhas duplicadas, linha de TOTAL no fim, processos com número inválido
  - nº do processo digitado na coluna errada (H) em "Multas canceladas"
  - status com data colada no texto ("12/02/2026-Processo arquivado")
  - colunas auxiliares com nome repetido (HIS1 e his1)

Uso:  python -m pipeline.generate_fake_data [--data-referencia 2026-12-10] [--seed 42] [--out data/raw]
"""
from __future__ import annotations

import argparse
import datetime as dt
import random
import re
from pathlib import Path

from faker import Faker
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from . import geo
from .contracts import ARQ_HISHMP, ARQ_RESUMO

NBSP = '\xa0'
INICIO_MUNDO = dt.date(2024, 3, 1)
FIM_MUNDO = dt.date(2026, 11, 30)

STATUS_CONSTRUTORA = ['NOTIFICADO', 'RENOTIFICAR', 'COM DOCUMENTOS ', 'Com documentos', 'SEM RESPOSTA',
                      'EM ANÁLISE', 'em analise', 'REGULAR', 'IRREGULAR', 'Irregular ']
ATRIBUICOES = ['Empresa renotificada', 'Solicitação de alvará', 'Aguardando documentos', 'Análise técnica',
               'Vistoria agendada']
TIPOS_RUA = ['Rua', 'Avenida', 'Alameda', 'Travessa', 'R.', 'Av.']
PREFIXOS_EMP = ['Residencial', 'Edifício', 'Condomínio', 'Vista', 'Parque', 'Jardim', 'Living', 'Studio']
D = dt.timedelta


# ======================================================================= MUNDO
class Mundo:
    """Tudo que é 'verdade' no mundo fictício. Não depende da data de referência."""

    def __init__(self, seed: int = 42, escala: int = 1):
        """`escala` multiplica empresas, processos, fluxos, Airbnb e dação (benchmark de volume).
        escala=1 gera exatamente o mundo da demo."""
        if escala < 1:
            raise ValueError('escala deve ser >= 1')
        self.rng = r = random.Random(seed)
        self.fake = Faker('pt_BR')
        self.fake.seed_instance(seed)
        self._seis: set[str] = set()

        self.empresas = []
        for _ in range(260 * escala):
            nome = self._empresa()
            self.empresas.append({'nome': nome, 'cnpj': self._cnpj(),
                                  'variante': nome.upper().replace(' LTDA', ' LTDA.') if r.random() < 0.15 else None})

        self.processos = []
        for _ in range(980 * escala):
            his1 = r.choice([0, 0, 0] + list(range(4, 320)))
            his2 = r.choice([0, 0] + list(range(4, 300)))
            hmp = r.choice([0, 0, 0, 0] + list(range(2, 160)))
            p = {'sei': self._sei(), 'empresa': r.choice(self.empresas), 'endereco': self._endereco(),
                 'contribuinte': self._contribuinte(), 'empreendimento': self._empreendimento(),
                 'his1': his1, 'his2': his2, 'hmp': his2 and hmp, 'data': self._data(),
                 'status': r.choice(STATUS_CONSTRUTORA), 'atrib': r.choice(ATRIBUICOES)}
            p['total'] = p['his1'] + p['his2'] + p['hmp']
            self.processos.append(p)

        # linha do tempo do fluxo sancionatório para parte dos processos com unidades
        candidatos = [p for p in self.processos if p['total'] > 0]
        for p in r.sample(candidatos, min(150 * escala, len(candidatos))):
            p['fluxo'] = self._linha_do_tempo(p)

        # Airbnb: denúncias com data própria; um processo pode ter várias unidades
        self.airbnb = []
        for p in r.sample(self.processos, 320 * escala):
            data = self._data(dt.date(2025, 1, 1))
            for _ in range(r.choice([1, 1, 1, 2, 3])):
                pessoa = r.random() < 0.4
                self.airbnb.append({
                    'p': p, 'data': data + D(days=r.randint(0, 20)), 'sem_sei': r.random() < 0.03,
                    'nome': self.fake.name() if pessoa else p['empresa']['nome'],
                    'doc': (f'999.{r.randint(0, 999):03d}.{r.randint(0, 999):03d}-{r.randint(0, 99):02d}'
                            if pessoa else p['empresa']['cnpj']),
                    'unidade': str(r.randint(11, 2408)), 'his1': 1 if r.random() < 0.4 else None,
                    'his2': 1 if r.random() < 0.3 else None,
                    'status': r.choice(['Notificado', 'Notificar Empreendimento', 'Denúncia Munícipe', 'Arquivado',
                                        'Em análise']),
                    'obs': r.choice(['', '', 'Anúncio removido', 'Reincidente', 'Aguardando resposta'])})

        self.dacao = []
        for p in r.sample(self.processos, 10 * escala):
            for _ in range(r.randint(1, 3)):
                self.dacao.append({'p': p, 'sei_terr': self._sei(2026), 'nome': self.fake.name(),
                                   'doc': f'999.{r.randint(0, 999):03d}.000-00', 'end_terr': self._endereco(),
                                   'unidade': str(r.randint(11, 300)), 'his1': r.choice([1, None]),
                                   'his2': r.choice([1, None]), 'data': self._data(dt.date(2026, 1, 1))})

    # ------------------------------------------------------------ fluxo de cada processo
    def _linha_do_tempo(self, p) -> dict:
        r = self.rng
        f = {'prazo15': p['data'] + D(days=r.randint(20, 120))}
        f['smul'] = f['prazo15'] + D(days=r.randint(25, 80))
        if r.random() < 0.12:                                      # consulta à assessoria jurídica
            f['aj'] = f['prazo15'] + D(days=r.randint(2, 10))
            f['aj_fim'] = f['aj'] + D(days=r.randint(15, 50))
            f['smul'] = max(f['smul'], f['aj_fim'])
        f['multa'] = f['smul'] + D(days=r.randint(40, 160))
        f['publicada'] = f['multa'] + D(days=r.randint(7, 30))
        f['multadas'] = max(1, int(p['total'] * r.uniform(0.05, 0.9)))
        f['valor'] = f['multadas'] * r.uniform(4_500, 26_000)
        if r.random() < 0.5:
            f['aleg'] = f['multa'] + D(days=r.randint(10, 30))
            f['aleg_fim'] = f['aleg'] + D(days=r.randint(15, 60))
        x = r.random()
        base = f.get('aleg_fim', f['publicada'])
        if x < 0.55:
            f['cobranca'] = base + D(days=r.randint(15, 90))
            f['pub_doc'] = f['cobranca'] - D(days=r.randint(20, 60))
            f['pago'] = f['cobranca'] + D(days=r.randint(20, 120)) if r.random() < 0.45 else None
            f['fase'] = r.choice(['O débito foi inscrito na dívida ativa', 'Prazo para pagamento',
                                  'Cobrança administrativa'])
        elif x < 0.72:
            f['cancelada'] = base + D(days=r.randint(15, 120))
            f['motivo_canc'] = r.choice(['Processo arquivado', 'Multa cancelada pelo Secretário',
                                         'Regularizado após defesa'])
        elif x < 0.84:
            f['recurso'] = base + D(days=r.randint(10, 40))
        f['contrib'] = p['contribuinte']
        return f

    # ------------------------------------------------------------ valores base
    def _sei(self, ano: int | None = None) -> str:
        while True:
            a = ano or self.rng.choice([2024, 2025, 2026])
            s = f'6014.{a}/{self.rng.randint(1, 9_999_999):07d}-{self.rng.randint(0, 9)}'
            if s not in self._seis:
                self._seis.add(s)
                return s

    def _cnpj(self) -> str:
        # prefixo 99 + dígitos aleatórios: formato de CNPJ, mas fictício
        n = f'99{self.rng.randint(0, 999_999):06d}0001{self.rng.randint(0, 99):02d}'
        return f'{n[:2]}.{n[2:5]}.{n[5:8]}/{n[8:12]}-{n[12:]}'

    def _contribuinte(self) -> str:
        r = self.rng
        return f'{r.randint(1, 309):03d}.{r.randint(1, 300):03d}.{r.randint(1, 999):04d}-{r.randint(0, 9)}'

    def _empresa(self) -> str:
        r = self.rng
        base = self.fake.last_name() + ' ' + r.choice(['Empreendimentos', 'Incorporadora', 'Construtora',
                                                       'Participações', 'Desenvolvimento Imobiliário'])
        return base + r.choice([' LTDA', ' SPE LTDA', ' S.A.', ' Ltda', ''])

    def _endereco(self) -> str:
        """Com pipeline/ref/ruas_sp.csv: nome de uma rua residencial real (geografia real, sem número de
        imóvel, para não apontar para nenhum prédio de verdade). Sem o CSV: rua inventada pelo Faker."""
        r = self.rng
        ruas = geo.ruas()
        if ruas:
            subs = [s for s in ruas if ruas[s]]
            sub = r.choices(subs, weights=[geo.PESOS_SUB.get(s, 1.0) for s in subs])[0]
            rua = r.choice(ruas[sub])['logradouro']
            rua = re.sub(r'^Rua ', 'R. ', rua) if r.random() < 0.2 else rua
            rua = re.sub(r'^Avenida ', 'Av. ', rua) if r.random() < 0.3 else rua
            return f'{rua}, S/N' if r.random() < 0.03 else rua
        rua = f'{r.choice(TIPOS_RUA)} {self.fake.street_name().split(" ", 1)[-1]}'
        if r.random() < 0.03:
            return f'{rua}, S/N'
        num = r.randint(10, 3500)
        return r.choice([f'{rua}, {num}', f'{rua}, n. {num}', f'{rua}, nº {num}', f'{rua} {num}'])

    def _empreendimento(self) -> str:
        if self.rng.random() < 0.05:
            return 'Terreno'
        return f'{self.rng.choice(PREFIXOS_EMP)} {self.fake.last_name()}'

    def _data(self, ini=INICIO_MUNDO, fim=FIM_MUNDO) -> dt.date:
        return ini + D(days=self.rng.randint(0, (fim - ini).days))


# ======================================================================= SUJEIRA
class Sujeira:
    """Imperfeições de digitação. Usa um sorteio próprio, separado do mundo."""

    def __init__(self, rng: random.Random):
        self.r = rng

    def texto(self, s: str, p: float = 0.12) -> str:
        if not s or self.r.random() > p:
            return s
        return self.r.choice([NBSP + s, s + '  ', s.upper(), s.lower(), ' ' + s])

    def data(self, d: dt.date, formato_texto: str = 'dmy'):
        """Data do Excel (60%), ou texto em dd/mm/aaaa / m/d/aaaa (o formato da coluna)."""
        if self.r.random() < 0.6:
            return dt.datetime(d.year, d.month, d.day)
        return f'{d.month}/{d.day}/{d.year}' if formato_texto == 'mdy' else d.strftime('%d/%m/%Y')

    def valor(self, v: float):
        x = self.r.random()
        if x < 0.72:
            return round(v, 2)
        if x < 0.95:
            inteiro, cent = f'{v:,.2f}'.split('.')
            return f'R$ {inteiro.replace(",", ".")},{cent}'
        return None if x < 0.98 else '#REF!'


# ======================================================================= PLANILHAS
def _cab(ws, titulos, linha):
    for i, t in enumerate(titulos, start=1):
        c = ws.cell(row=linha, column=i, value=t)
        c.font = Font(bold=True, color='FFFFFF')
        c.fill = PatternFill('solid', fgColor='1F4E78')


def _titulo(ws, texto):
    ws.cell(row=1, column=1, value=texto).font = Font(bold=True, size=13)


def _situacao(f: dict, hoje: dt.date) -> dict:
    """Em quais abas do Resumo o processo aparece no dia `hoje`."""
    def em(ini, fim=None):
        return ini is not None and ini <= hoje and (fim is None or hoje < fim)
    s = {
        'prazo15': em(f['prazo15'], f.get('aj') or f['smul']),
        'aj': em(f.get('aj'), f.get('aj_fim')),
        'smul': em(f['smul'], f['multa']),
        'multa': em(f['multa']),
        'aleg': em(f.get('aleg'), f.get('aleg_fim')),
        'recurso': em(f.get('recurso')),
        'cobranca': em(f.get('cobranca')),
        'cancelada': em(f.get('cancelada')),
    }
    s['pago'] = s['cobranca'] and em(f.get('pago'))
    return s


def gerar(out: Path, seed: int = 42, data_referencia: dt.date | None = None, escala: int = 1) -> dict[str, Path]:
    hoje = data_referencia or dt.date.today()
    m = Mundo(seed, escala)
    r = random.Random(f'{seed}-{hoje.isoformat()}')     # sujeira muda a cada carga, o mundo não
    s = Sujeira(r)
    out.mkdir(parents=True, exist_ok=True)
    visiveis = [p for p in m.processos if p['data'] <= hoje]

    # ------------------------------------------------ planilha HIS e HMP
    wb = Workbook()
    ws = wb.active
    ws.title = 'Processos Construtora'
    _cab(ws, ['STATUS', 'ATRIBUIÇÃO', 'N° SEI', 'EMPRESA', 'CNPJ', 'Endereço do Empreendimento', 'Nº Contribuinte',
              'Nome do Empreendimento', 'HIS1', 'HIS2', 'HMP', 'Data da Notificação', 'Mês', 'Unidades',
              'his1', 'his2', 'hmp'], 1)

    def un(v):
        x = r.random()
        return '-' if v == 0 and x < 0.15 else ('' if v == 0 and x < 0.3 else v)

    linhas = []
    for p in visiveis:
        emp = p['empresa']
        nome_emp = emp['variante'] if emp['variante'] and r.random() < 0.5 else emp['nome']
        linhas.append([
            s.texto(p['status'], 0.1), p['atrib'], s.texto(p['sei'], 0.05), s.texto(nome_emp),
            emp['cnpj'] if r.random() > 0.08 else emp['cnpj'].replace('.', '').replace('/', '').replace('-', ''),
            s.texto(p['endereco'], 0.15), p['contribuinte'], p['empreendimento'],
            un(p['his1']), un(p['his2']), un(p['hmp']), s.data(p['data']),
            p['data'].strftime('%B/%A'), p['total'], p['his1'], p['his2'], p['hmp'],
        ])
    # duplicadas exatas (copiar e colar duas vezes) e linhas com SEI inválido
    for _ in range(max(1, len(linhas) // 40)):
        linhas.insert(r.randint(0, len(linhas)), list(r.choice(linhas)))
    for lixo in ['em cadastro', '', '#REF!', '6014.2025/12-3', 'ver com Ana', '6014 2025 0001234 5']:
        suja = list(r.choice(linhas))
        suja[2] = lixo
        linhas.insert(r.randint(0, len(linhas)), suja)
    for linha in linhas:
        ws.append(linha)

    ws = wb.create_sheet('Processos Airbnb')
    _cab(ws, ['N° SEI', 'Nome da Empresa ou Pessoa', 'CNPJ ou CPF', 'Endereço do Empreendimento',
              'Nome do Empreendimento', 'Nº Contribuinte', 'Número da Unidade denunciada', 'HIS1', 'HIS2', 'HMP',
              'Data da Notificação', 'Status', 'OBS'], 1)
    for a in m.airbnb:
        if a['data'] > hoje:
            continue
        p = a['p']
        ws.append([None if a['sem_sei'] else p['sei'], a['nome'], a['doc'], p['endereco'], p['empreendimento'],
                   p['contribuinte'], a['unidade'], a['his1'], a['his2'], None, s.data(a['data']), a['status'],
                   a['obs']])

    ws = wb.create_sheet('Processos Dação')
    _cab(ws, ['N° SEI (Mãe)', 'N° SEI (Terrenistas)', 'Nome da Empresa ou Pessoa ', 'CNPJ ou CPF',
              'Endereço do Empreendimento', 'Nº Contribuinte', 'Endereço dos Terrenistas ', 'Nome do Empreendimento',
              'Nome Número da Unidade', 'HIS1', 'HIS2', 'HMP', 'Data da Notificação', 'Mês', 'OBS'], 1)
    for d in m.dacao:
        if d['data'] > hoje:
            continue
        p = d['p']
        ws.append([p['sei'], d['sei_terr'], d['nome'], d['doc'], p['endereco'], p['contribuinte'], d['end_terr'],
                   p['empreendimento'], d['unidade'], d['his1'], d['his2'], None, d['data'].strftime('%d/%m/%Y'),
                   '', ''])

    # abas que existem na real e o pipeline IGNORA (ruído de propósito)
    ws = wb.create_sheet('Dados para Gráfico')
    for rot in ['Aguardando Revisor', 'Multas Totais', 'Com Defesa']:
        ws.append([rot, '#REF!', '#REF!'])
    wb.create_sheet('Planilha1')
    p_hishmp = out / ARQ_HISHMP
    wb.save(p_hishmp)

    # ------------------------------------------------ planilha RESUMO
    fluxo = [(p, p['fluxo'], _situacao(p['fluxo'], hoje)) for p in m.processos if 'fluxo' in p]
    wb = Workbook()
    base_cab = ['Nº Processo ', 'Nome da Empresa', 'Empreendimento', 'Nº de Unidades', 'Nº de Unidades Multadas']

    def base(p, f, valor=True):
        return [s.texto(p['sei'], 0.04), s.texto(p['empresa']['nome']), 1, p['total'], f['multadas'],
                s.valor(f['valor']) if valor else None]

    ws = wb.active
    ws.title = 'Multas Totais'
    _titulo(ws, 'MULTAS TOTAIS ( Valores Sujeitos a Recálculo )')
    _cab(ws, base_cab + ['Valor da Multa', 'Aplicada ou Publicada', 'STATUS', 'Contribuinte', 'Endereço',
                         'data encaminhamento p cálculo', 'Data do cálculo da Multa'], 2)
    n = 0
    for p, f, st in fluxo:
        if not st['multa']:
            continue
        publicada = hoje >= f['publicada']
        status = ('Cancelada' if st['cancelada'] else 'Em cobrança' if st['cobranca'] else 'Defesa' if st['aleg']
                  else 'Publicada DOC' if publicada else 'Aguard assinatura Secretário')
        ws.append(base(p, f) + ['Multa Publicada' if publicada else 'Multa Aplicada', status, f['contrib'],
                                p['endereco'], s.data(f['smul']), s.data(f['multa'])])
        n += 1
    ws.append(['TOTAL', None, None, None, f'=SUM(E3:E{n + 2})', f'=SUM(F3:F{n + 2})'])

    ws = wb.create_sheet('Multas Cobradas')
    _titulo(ws, 'MULTAS COBRADAS')
    _cab(ws, base_cab + ['Valor da Multa', 'Data da Publicação da Multa', 'Data da Cobrança da Multa',
                         'Status do Pagamento', 'Fase Administrativa'], 2)
    for p, f, st in fluxo:
        if st['cobranca']:
            pag = r.choice(['Paga', 'paga']) if st['pago'] else r.choice(['multa cobrada e não paga', 'Parcelada',
                                                                            'Aguardando pagamento'])
            # nesta aba as datas em texto vêm no formato americano (m/d/aaaa), como na real
            ws.append(base(p, f) + [s.data(f['pub_doc'], 'mdy'), s.data(f['cobranca'], 'mdy'), pag,
                                    'Encerrado' if st['pago'] else f['fase']])

    ws = wb.create_sheet('Multas canceladas')
    _titulo(ws, 'MULTAS CANCELADAS / Processos arquivados')
    _cab(ws, base_cab + ['Valor da Multa', 'STATUS'], 2)
    i = 0
    for p, f, st in fluxo:
        if st['cancelada']:
            linha = base(p, f) + [f"{f['cancelada'].strftime('%d/%m/%Y')}-{f['motivo_canc']}"]
            if i % 4 == 0:                         # nº do processo digitado na coluna H, coluna A vazia
                linha[0] = None
                linha += [p['sei']]
            ws.append(linha)
            i += 1

    ws = wb.create_sheet('Aguardando cálculo Smul')
    _titulo(ws, 'AGUARDANDO ANÁLISE DE CÁLCULO - SMUL')
    _cab(ws, base_cab + ['Valor da Multa', 'Multas aplicadas', 'Data de envio para SMUL '], 2)
    for p, f, st in fluxo:
        if st['smul']:
            ws.append(base(p, f, valor=False) + [r.choice(['Smul para cálculo de multa', 'Recálculo solicitado']),
                                                 s.data(f['smul'])])

    ws = wb.create_sheet('Prazo 15 Dias Sancionatório')
    _titulo(ws, 'AGUARDANDO PRAZO 15 DIAS - SANCIONATÓRIO')
    _cab(ws, base_cab + ['Valor da Multa'], 2)
    for p, f, st in fluxo:
        if st['prazo15']:
            ws.append(base(p, f))

    ws = wb.create_sheet('Aguardando AJ')
    _titulo(ws, 'AGUARDANDO CONSULTA AJ')
    _cab(ws, base_cab + ['Observação'], 2)
    for p, f, st in fluxo:
        if st['aj']:
            ws.append(base(p, f)[:5] + [r.choice(['Em consulta à AJ via e-mail', 'Retorno previsto próxima semana'])])

    # Alegações finais: SEM linha de cabeçalho (só o título), como na real
    ws = wb.create_sheet('Alegações Finais')
    _titulo(ws, 'PROCESSOS ALEGAÇÕES FINAIS')
    for p, f, st in fluxo:
        if st['aleg']:
            ws.append(base(p, f) + [r.choice(['Aguard Secretário assinar', 'Em análise jurídica', 'Prazo correndo'])])

    ws = wb.create_sheet('Recurso para o Prefeito')
    _titulo(ws, 'PROCESSOS COM POSSIBILIDADE DE RECURSO AO PREFEITO')
    _cab(ws, base_cab + ['Valor da Multa', 'STATUS'], 2)
    for p, f, st in fluxo:
        if st['recurso']:
            ws.append(base(p, f) + [r.choice(['Recurso enviado ao Prefeito', 'Prazo de recurso aberto'])])

    p_resumo = out / ARQ_RESUMO
    wb.save(p_resumo)
    return {'resumo': p_resumo, 'hishmp': p_hishmp}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--seed', type=int, default=42)
    ap.add_argument('--out', default='data/raw')
    ap.add_argument('--data-referencia', type=dt.date.fromisoformat, default=None)
    ap.add_argument('--escala', type=int, default=1, help='multiplica o volume (benchmark)')
    a = ap.parse_args()
    for k, v in gerar(Path(a.out), a.seed, a.data_referencia, a.escala).items():
        print(f'[fake] {k}: {v}')


if __name__ == '__main__':
    main()
