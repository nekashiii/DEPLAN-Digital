-- Situação ATUAL de cada processo no fluxo sancionatório (a etapa mais avançada em que ele aparece).
-- É a entrada do snapshot: quando a etapa muda entre uma carga e outra, o snapshot abre uma nova versão.
with etapas as (
    select
        processo,
        case
            when etapa = 'multas_cobradas' and upper(status) like 'PAG%' then 'multa_paga'
            when etapa = 'multas_totais' then 'multa_aplicada'
            else etapa
        end as etapa,
        case
            when etapa = 'multas_cobradas' and upper(status) like 'PAG%' then 9
            when etapa = 'multas_canceladas' then 8
            when etapa = 'multas_cobradas'   then 7
            when etapa = 'recurso_prefeito'  then 6
            when etapa = 'alegacoes_finais'  then 5
            when etapa = 'multas_totais'     then 4
            when etapa = 'aguardando_smul'   then 3
            when etapa = 'aguardando_aj'     then 2
            when etapa = 'prazo_15_dias'     then 1
        end as ordem_etapa
    from {{ ref('stg_resumo_etapas') }}
)
select
    processo,
    arg_max(etapa, ordem_etapa) as etapa_atual,
    max(ordem_etapa)            as ordem_etapa
from etapas
group by processo
