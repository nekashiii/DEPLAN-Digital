-- Mapa de calor: valor por subprefeitura em cada categoria do mapa do dashboard.
with base as (
    select 'notificados' as categoria, subprefeitura, 1 as valor from {{ ref('fct_notificacao') }}
    union all
    select 'unidFisc', subprefeitura, total_unidades from {{ ref('fct_notificacao') }} where total_unidades > 0
    union all
    select 'multas', subprefeitura, 1 from {{ ref('fct_etapa_processo') }} where etapa = 'multas_totais'
    union all
    select 'airbnb', subprefeitura, 1 from {{ ref('fct_airbnb') }}
    union all
    select 'dacao', subprefeitura, 1 from {{ ref('fct_dacao') }}
)
select categoria, subprefeitura, sum(valor)::bigint as valor
from base
group by all
