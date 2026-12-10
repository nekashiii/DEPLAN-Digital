-- Reconciliação: o total de multas do KPI tem que bater com o fato (nada se perde entre camadas).
select k."multasTotais", f.n
from {{ ref('mart_kpis') }} k
cross join (select count(*) as n from {{ ref('fct_etapa_processo') }} where etapa = 'multas_totais') f
where k."multasTotais" <> f.n
