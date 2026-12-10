select a.*, g.lat, g.lon, g.subprefeitura,
       coalesce(s.subprefeitura_nome, 'Não localizado') as subprefeitura_nome
from {{ ref('stg_airbnb') }} a
left join {{ ref('int_geo_enderecos') }} g on g.endereco_original = a.endereco_original
left join {{ ref('dim_subprefeitura') }} s on s.subprefeitura = g.subprefeitura
