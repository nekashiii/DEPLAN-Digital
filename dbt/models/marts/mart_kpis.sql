-- Os números do topo do dashboard (1 linha). Os nomes das colunas são o contrato com o front.
with n as (select * from {{ ref('fct_notificacao') }}),
     e as (select * from {{ ref('fct_etapa_processo') }})
select
    (select count(*) from n)                                                  as notificados,
    (select sum(his1) from n)                                                 as his1,
    (select sum(his2) from n)                                                 as his2,
    (select sum(hmp)  from n)                                                 as hmp,
    (select sum(total_unidades) from n)                                       as "unidFisc",
    (select count(distinct sei) from {{ ref('fct_airbnb') }})                 as airbnb,
    (select count(distinct x) from (select sei_mae as x from {{ ref('fct_dacao') }}
                                    union select sei_terrenista from {{ ref('fct_dacao') }}) where x is not null) as dacao,
    count(*) filter (where etapa = 'multas_totais')                           as "multasTotais",
    coalesce(sum(unidades_multadas) filter (where etapa = 'multas_totais'), 0) as multadas,
    round(coalesce(sum(valor_multa) filter (where etapa = 'multas_totais'), 0), 2) as "valorMultas",
    count(*) filter (where etapa = 'multas_cobradas')                         as "multasCobradas",
    count(*) filter (where etapa = 'multas_canceladas')                       as "multasCanceladas",
    count(*) filter (where etapa = 'alegacoes_finais')                        as "alegFinais",
    count(*) filter (where etapa = 'recurso_prefeito')                        as "recursoPrefeito",
    count(*) filter (where etapa = 'aguardando_aj')                           as "aguAJ",
    count(*) filter (where etapa = 'aguardando_smul')                         as "aguSmul",
    coalesce(sum(unidades) filter (where etapa = 'aguardando_smul'), 0)       as "unidSmul",
    count(*) filter (where etapa = 'prazo_15_dias')                           as prazo15
from e
