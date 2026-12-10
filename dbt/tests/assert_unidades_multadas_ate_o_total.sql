-- Regra de negócio: não dá para multar mais unidades do que o empreendimento tem.
{{ config(severity='warn') }}
select processo, unidades, unidades_multadas
from {{ ref('fct_etapa_processo') }}
where unidades_multadas > unidades
