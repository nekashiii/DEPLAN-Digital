-- Pelo menos 90% dos empreendimentos notificados precisam estar no mapa.
{{ config(severity='warn') }}
select count(*) filter (where subprefeitura is not null) * 1.0 / count(*) as taxa
from {{ ref('fct_notificacao') }}
having taxa < 0.9
