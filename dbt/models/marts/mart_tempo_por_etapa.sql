-- Quanto tempo os processos ficam em cada etapa (a partir do histórico do snapshot).
-- Passagens concluídas = o processo já saiu da etapa; em andamento = ainda está nela hoje.
{% set hoje = "cast('" ~ var('data_referencia', run_started_at.strftime('%Y-%m-%d')) ~ "' as date)" %}
with periodos as (
    select
        processo, etapa_atual as etapa, ordem_etapa,
        dbt_valid_from::date as entrou_em,
        dbt_valid_to::date   as saiu_em,
        date_diff('day', dbt_valid_from::date, coalesce(dbt_valid_to::date, {{ hoje }})) as dias
    from {{ ref('snap_processo_situacao') }}
)
select
    etapa,
    min(ordem_etapa)                                                      as ordem_etapa,
    count(distinct processo)                                              as processos,
    count(*) filter (where saiu_em is not null)                           as passagens_concluidas,
    round(avg(dias) filter (where saiu_em is not null), 1)                as media_dias,
    round(median(dias) filter (where saiu_em is not null), 1)             as mediana_dias,
    round(quantile_cont(dias, 0.9) filter (where saiu_em is not null), 1) as p90_dias,
    count(*) filter (where saiu_em is null)                               as em_andamento,
    round(avg(dias) filter (where saiu_em is null), 1)                    as idade_media_em_andamento
from periodos
group by etapa
