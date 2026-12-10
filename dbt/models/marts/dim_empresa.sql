-- Uma linha por CNPJ. A mesma empresa aparece escrita de jeitos diferentes nas planilhas
-- ("Silva Incorporadora LTDA" x "SILVA INCORPORADORA LTDA."): o nome oficial é o mais frequente.
select
    cnpj,
    mode(empresa)                                       as empresa,
    count(distinct empresa)                             as grafias_diferentes,
    count(*)                                            as processos,
    sum(his1 + his2 + hmp)                              as unidades
from {{ ref('stg_construtora') }}
where cnpj is not null
group by cnpj
