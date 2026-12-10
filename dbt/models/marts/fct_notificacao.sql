-- Fato: empreendimento notificado (Processos Construtora) + localização.
select
    c.sei,
    c.status,
    c.atribuicao,
    c.cnpj,
    coalesce(e.empresa, c.empresa)          as empresa,
    c.empreendimento,
    c.endereco,
    c.contribuinte,
    c.his1, c.his2, c.hmp,
    c.his1 + c.his2 + c.hmp                 as total_unidades,
    c.data_notificacao,
    g.lat, g.lon,
    g.subprefeitura,
    coalesce(s.subprefeitura_nome, 'Não localizado') as subprefeitura_nome,
    c._linha
from {{ ref('stg_construtora') }} c
left join {{ ref('dim_empresa') }} e using (cnpj)
left join {{ ref('int_geo_enderecos') }} g on g.endereco_original = c.endereco_original
left join {{ ref('dim_subprefeitura') }} s on s.subprefeitura = g.subprefeitura
