-- Quarentena: linhas que NÃO entraram na silver e por quê.
-- Fica visível no painel de qualidade em vez de sumir em silêncio.
{% set fontes = [
    ('hishmp__construtora', 'sei', none), ('hishmp__airbnb', 'sei', none),
    ('resumo__multas_totais', 'processo', none), ('resumo__multas_cobradas', 'processo', none),
    ('resumo__multas_canceladas', 'processo', 'processo_col_h'), ('resumo__aguardando_smul', 'processo', none),
    ('resumo__prazo_15_dias', 'processo', none), ('resumo__aguardando_aj', 'processo', none),
    ('resumo__alegacoes_finais', 'processo', none), ('resumo__recurso_prefeito', 'processo', none),
] %}
with invalidas as (
{% for tabela, col, alt in fontes %}
    select '{{ tabela }}' as tabela, _arquivo as arquivo, _linha as linha, {{ col }} as valor_original
    from {{ source('bronze', tabela) }}
    where not {{ sei_valido(col) }} {% if alt %} and not {{ sei_valido(alt) }} {% endif %}
    union all
{% endfor %}
    select 'hishmp__dacao', _arquivo, _linha, sei_mae
    from {{ source('bronze', 'hishmp__dacao') }}
    where not {{ sei_valido('sei_mae') }} and not {{ sei_valido('sei_terrenista') }}
),
duplicadas as (
    select 'hishmp__construtora' as tabela, _arquivo as arquivo, _linha as linha, sei as valor_original
    from (select *, row_number() over (partition by _hash_linha order by _linha) as n
          from {{ source('bronze', 'hishmp__construtora') }})
    where n > 1 and {{ sei_valido('sei') }}
)
select tabela, arquivo, linha, valor_original,
       case when upper(trim(coalesce(valor_original, ''))) like 'TOTAL%' then 'linha de total'
            when {{ limpar_texto('valor_original') }} is null then 'sem nº de processo'
            else 'nº de processo inválido' end as motivo
from invalidas
union all
select tabela, arquivo, linha, valor_original, 'linha duplicada (cópia exata)' from duplicadas
