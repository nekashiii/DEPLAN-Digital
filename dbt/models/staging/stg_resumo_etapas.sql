-- Junta as 8 abas da "Planilha Resumo Fiscalização" numa tabela só, no formato longo:
-- 1 linha = 1 processo numa etapa do fluxo sancionatório.
{% set abas = {
    'multas_totais':     'resumo__multas_totais',
    'multas_cobradas':   'resumo__multas_cobradas',
    'multas_canceladas': 'resumo__multas_canceladas',
    'aguardando_smul':   'resumo__aguardando_smul',
    'prazo_15_dias':     'resumo__prazo_15_dias',
    'aguardando_aj':     'resumo__aguardando_aj',
    'alegacoes_finais':  'resumo__alegacoes_finais',
    'recurso_prefeito':  'resumo__recurso_prefeito',
} %}
{# colunas extras que só existem em algumas abas #}
{% set extras = {
    'status':              {'multas_totais': 'status', 'multas_canceladas': 'status', 'alegacoes_finais': 'status',
                            'recurso_prefeito': 'status', 'aguardando_smul': 'situacao',
                            'multas_cobradas': 'status_pagamento', 'aguardando_aj': 'observacao'},
    'aplicada_publicada':  {'multas_totais': 'aplicada_publicada'},
    'contribuinte':        {'multas_totais': 'contribuinte'},
    'endereco':            {'multas_totais': 'endereco'},
    'fase_administrativa': {'multas_cobradas': 'fase_administrativa'},
} %}
{% set datas = {
    'data_encaminhamento': {'multas_totais': ('data_encaminhamento', 'dmy')},
    'data_calculo':        {'multas_totais': ('data_calculo', 'dmy')},
    'data_publicacao':     {'multas_cobradas': ('data_publicacao', 'mdy')},
    'data_cobranca':       {'multas_cobradas': ('data_cobranca', 'mdy')},
    'data_envio_smul':     {'aguardando_smul': ('data_envio_smul', 'dmy')},
} %}

with uniao as (
{% for etapa, tabela in abas.items() %}
    select
        '{{ etapa }}' as etapa,
        {% if etapa == 'multas_canceladas' %}
        -- nesta aba o nº do processo às vezes foi digitado na coluna H
        case when {{ sei_valido('processo') }} then {{ limpar_texto('processo') }}
             when {{ sei_valido('processo_col_h') }} then {{ limpar_texto('processo_col_h') }} end as processo,
        {% else %}
        case when {{ sei_valido('processo') }} then {{ limpar_texto('processo') }} end as processo,
        {% endif %}
        {{ limpar_texto('empresa') }}                            as empresa,
        {{ numero_br('unidades') }}::integer                     as unidades,
        {{ numero_br('unidades_multadas') }}::integer            as unidades_multadas,
        {% if etapa == 'aguardando_aj' %} null::double {% else %} {{ numero_br('valor_multa') }} {% endif %} as valor_multa,
        {% for nome, mapa in extras.items() %}
        {% if etapa in mapa %}{{ limpar_texto(mapa[etapa]) }}{% else %}null::varchar{% endif %} as {{ nome }},
        {% endfor %}
        {% for nome, mapa in datas.items() %}
        {% if etapa in mapa %}{{ data_br(mapa[etapa][0], mapa[etapa][1]) }}{% else %}null::date{% endif %} as {{ nome }},
        {% endfor %}
        _linha, _arquivo, _carga_id
    from {{ source('bronze', tabela) }}
    {% if not loop.last %}union all{% endif %}
{% endfor %}
)
select
    *,
    -- "12/02/2026-Processo arquivado" -> data do status separada do texto
    try_strptime(regexp_extract(status, '^(\d{1,2}/\d{1,2}/\d{4})', 1), '%d/%m/%Y')::date as data_status,
    nullif(trim(regexp_replace(status, '^\d{1,2}/\d{1,2}/\d{4}\s*-\s*', '')), '')      as status_texto
from uniao
where processo is not null
