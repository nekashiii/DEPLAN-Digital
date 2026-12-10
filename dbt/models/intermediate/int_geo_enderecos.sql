-- endereço como veio na planilha -> coordenada + subprefeitura (do cache de geocodificação)
select
    v.endereco          as endereco_original,
    c.lat, c.lon,
    c.subprefeitura,
    coalesce(c.status, 'nao_encontrado') as geo_status
from {{ source('geo', 'enderecos_vistos') }} v
left join {{ source('geo', 'cache') }} c using (chave)
