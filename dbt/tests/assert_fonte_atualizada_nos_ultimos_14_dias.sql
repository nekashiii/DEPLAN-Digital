-- Frescor da FONTE (não do pipeline): se a planilha chega com o mesmo conteúdo (mesmo sha256) há mais de
-- 14 dias de cargas, provavelmente a equipe parou de atualizá-la. O pipeline roda verde e o painel parece
-- em dia, mas os números estão congelados. Avisa sem bloquear a publicação.
{{ config(severity='warn') }}
with conteudo as (
    select arquivo, sha256, min(data_referencia) as desde, max(data_referencia) as ate
    from {{ source('bronze', '_cargas') }}
    group by arquivo, sha256
),
ultima as (
    select arquivo, max(data_referencia) as data_referencia
    from {{ source('bronze', '_cargas') }}
    group by arquivo
)
select c.arquivo, c.desde as mesmo_conteudo_desde, u.data_referencia as ultima_carga,
       u.data_referencia - c.desde as dias_sem_mudanca
from conteudo c
join ultima u on u.arquivo = c.arquivo and u.data_referencia = c.ate
where u.data_referencia - c.desde > 14
