select d.*, g.lat, g.lon, g.subprefeitura,
       coalesce(s.subprefeitura_nome, 'Não localizado') as subprefeitura_nome
from {{ ref('stg_dacao') }} d
left join {{ ref('int_geo_enderecos') }} g on g.endereco_original = d.endereco_original
left join {{ ref('dim_subprefeitura') }} s on s.subprefeitura = g.subprefeitura
