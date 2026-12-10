-- Funil: dos empreendimentos notificados, quantos viraram multa, foram cobrados, pagos ou cancelados.
with e as (select * from {{ ref('fct_etapa_processo') }})
select * from (values
    (1, 'Notificados',        (select count(*) from {{ ref('fct_notificacao') }})),
    (2, 'Prazo de 15 dias',   (select count(distinct processo) from e where etapa = 'prazo_15_dias')),
    (3, 'Multados',           (select count(distinct processo) from e where etapa = 'multas_totais')),
    (4, 'Multas cobradas',    (select count(distinct processo) from e where etapa = 'multas_cobradas')),
    (5, 'Multas pagas',       (select count(distinct processo) from e where etapa = 'multas_cobradas'
                                                                  and upper(status) like 'PAG%')),
    (6, 'Multas canceladas',  (select count(distinct processo) from e where etapa = 'multas_canceladas'))
) as t(ordem, etapa, processos)
