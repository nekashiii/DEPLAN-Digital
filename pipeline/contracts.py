"""
Contratos de dados das fontes: quais abas o pipeline lê e como cada coluna é encontrada.

Dois modos, porque as planilhas reais são assim:
  - 'cabecalho': a coluna é achada pelo TEXTO do cabeçalho (normalizado, 1ª ocorrência).
                 Se uma coluna obrigatória sumir, a carga falha (schema drift) em vez de gerar número errado.
  - 'posicao':   a coluna é fixa pela LETRA (as abas do Resumo seguem um layout fixo A..L,
                 e uma delas nem tem linha de cabeçalho).
"""
from __future__ import annotations

ARQ_RESUMO = 'Planilha_Resumo_Fiscalizacao.xlsx'
ARQ_HISHMP = 'Fiscalizacao_HIS_e_HMP.xlsx'

# Colunas comuns a todas as abas do Resumo
_BASE_RESUMO = {'A': 'processo', 'B': 'empresa', 'C': 'qtd_empreendimentos', 'D': 'unidades',
                'E': 'unidades_multadas', 'F': 'valor_multa'}


def _resumo(aba: str, extras: dict[str, str]) -> dict:
    return {'arquivo': ARQ_RESUMO, 'aba': aba, 'modo': 'posicao', 'colunas': {**_BASE_RESUMO, **extras}}


CONTRATOS: dict[str, dict] = {
    # ---------------------------------------------------------------- Fiscalização HIS e HMP
    'hishmp__construtora': {
        'arquivo': ARQ_HISHMP, 'aba': 'Processos Construtora', 'modo': 'cabecalho',
        'colunas': {
            'status': ['status'], 'atribuicao': ['atribuicao'], 'sei': ['nsei', 'sei'],
            'empresa': ['empresa'], 'cnpj': ['cnpj'], 'endereco': ['enderecodoempreend'],
            'contribuinte': ['nocontribuinte', 'ncontribuinte', 'contribuinte'], 'empreendimento': ['nomedoempreend'],
            'his1': ['his1'], 'his2': ['his2'], 'hmp': ['hmp'], 'data_notificacao': ['datadanotifica'],
        },
        'obrigatorias': ['sei', 'his1', 'his2', 'hmp'],
    },
    'hishmp__airbnb': {
        'arquivo': ARQ_HISHMP, 'aba': 'Processos Airbnb', 'modo': 'cabecalho',
        'colunas': {
            'sei': ['nsei', 'sei'], 'nome': ['nomedaempresa'], 'documento': ['cnpjoucpf'],
            'endereco': ['enderecodoempreend'], 'empreendimento': ['nomedoempreend'],
            'contribuinte': ['nocontribuinte', 'ncontribuinte'], 'unidade': ['numerodaunidade'],
            'his1': ['his1'], 'his2': ['his2'],
            'hmp': ['hmp'], 'data_notificacao': ['datadanotifica'], 'status': ['status'], 'obs': ['obs'],
        },
        'obrigatorias': ['sei'],
    },
    'hishmp__dacao': {
        'arquivo': ARQ_HISHMP, 'aba': 'Processos Dação', 'modo': 'cabecalho',
        'colunas': {
            'sei_mae': ['nseimae'], 'sei_terrenista': ['nseiterrenista'], 'nome': ['nomedaempresa'],
            'documento': ['cnpjoucpf'], 'endereco': ['enderecodoempreend'],
            'contribuinte': ['nocontribuinte', 'ncontribuinte'],
            'empreendimento': ['nomedoempreend'], 'unidade': ['nomenumerodaunidade'], 'his1': ['his1'],
            'his2': ['his2'], 'hmp': ['hmp'], 'data_notificacao': ['datadanotifica'], 'obs': ['obs'],
        },
        'obrigatorias': ['sei_mae'],
    },
    # ---------------------------------------------------------------- Resumo Fiscalização
    'resumo__multas_totais': _resumo('Multas Totais', {
        'G': 'aplicada_publicada', 'H': 'status', 'I': 'contribuinte', 'J': 'endereco',
        'K': 'data_encaminhamento', 'L': 'data_calculo'}),
    'resumo__multas_cobradas': _resumo('Multas Cobradas', {
        'G': 'data_publicacao', 'H': 'data_cobranca', 'I': 'status_pagamento', 'J': 'fase_administrativa'}),
    'resumo__multas_canceladas': _resumo('Multas canceladas', {'G': 'status', 'H': 'processo_col_h'}),
    'resumo__aguardando_smul': _resumo('Aguardando cálculo Smul', {'G': 'situacao', 'H': 'data_envio_smul'}),
    'resumo__prazo_15_dias': _resumo('Prazo 15 Dias Sancionatório', {}),
    'resumo__aguardando_aj': {**_resumo('Aguardando AJ', {}),
                              'colunas': {**_BASE_RESUMO, 'F': 'observacao'}},
    'resumo__alegacoes_finais': _resumo('Alegações Finais', {'G': 'status'}),
    'resumo__recurso_prefeito': _resumo('Recurso para o Prefeito', {'G': 'status'}),
}
