-- Quantos processos havia em cada etapa em cada carga (foto de cada data de referência).
with cargas as (
    select distinct data_referencia from {{ source('bronze', '_cargas') }} where data_referencia is not null
)
select
    c.data_referencia,
    s.etapa_atual as etapa,
    count(*)      as processos
from cargas c
join {{ ref('snap_processo_situacao') }} s
  on s.dbt_valid_from::date <= c.data_referencia
 and (s.dbt_valid_to is null or s.dbt_valid_to::date > c.data_referencia)
group by all
