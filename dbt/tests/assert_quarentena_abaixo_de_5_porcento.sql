-- Alarme de qualidade: se mais de 5% das linhas da origem caírem na quarentena,
-- provavelmente a planilha mudou de layout e o pipeline deve parar.
with origem as (
    select (select count(*) from {{ source('bronze', 'hishmp__construtora') }})
         + (select count(*) from {{ source('bronze', 'resumo__multas_totais') }}) as n
),
rej as (
    select count(*) as n from {{ ref('stg_rejeitados') }}
    where tabela in ('hishmp__construtora', 'resumo__multas_totais') and motivo <> 'linha duplicada (cópia exata)'
)
select rej.n, origem.n from rej, origem where rej.n > 0.05 * origem.n
