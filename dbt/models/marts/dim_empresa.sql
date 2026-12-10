-- Uma linha por CNPJ. A mesma empresa aparece escrita de jeitos diferentes nas planilhas
-- ("Silva Incorporadora LTDA" x "SILVA INCORPORADORA LTDA."): o nome oficial é o mais frequente.
-- Empate entre grafias: vence a primeira em ordem alfabética (maiúsculas antes), para o resultado
-- ser o mesmo a cada execução (mode() escolhia qualquer uma).
with base as (
    select * from {{ ref('stg_construtora') }}
    where cnpj is not null
),
nome_oficial as (
    select cnpj, empresa
    from (
        select cnpj, empresa, count(*) as vezes
        from base
        where empresa is not null
        group by cnpj, empresa
    )
    qualify row_number() over (partition by cnpj order by vezes desc, empresa) = 1
),
totais as (
    select
        cnpj,
        count(distinct empresa)                         as grafias_diferentes,
        count(*)                                        as processos,
        sum(his1 + his2 + hmp)                          as unidades
    from base
    group by cnpj
)
select t.cnpj, o.empresa, t.grafias_diferentes, t.processos, t.unidades
from totais t
left join nome_oficial o using (cnpj)
