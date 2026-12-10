-- Integridade do histórico: um processo nunca pode estar em duas etapas ao mesmo tempo.
select a.processo
from {{ ref('snap_processo_situacao') }} a
join {{ ref('snap_processo_situacao') }} b
  on a.processo = b.processo and a.dbt_scd_id <> b.dbt_scd_id
 and a.dbt_valid_from < coalesce(b.dbt_valid_to, '9999-12-31'::timestamp)
 and b.dbt_valid_from < coalesce(a.dbt_valid_to, '9999-12-31'::timestamp)
