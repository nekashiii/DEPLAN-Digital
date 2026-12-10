-- Processos Construtora: 1 linha por empreendimento notificado.
-- Limpa tipos, padroniza status/CNPJ e remove as linhas copiadas em duplicidade.
with origem as (
    select * from {{ source('bronze', 'hishmp__construtora') }}
    where {{ sei_valido('sei') }}
),
dedup as (
    -- duplicata exata (mesmo conteúdo em todas as colunas): fica a 1ª ocorrência
    select *, row_number() over (partition by _hash_linha order by _linha) as _ordem
    from origem
)
select
    {{ limpar_texto('sei') }}                                   as sei,
    {{ normalizar('status') }}                                  as status,
    {{ limpar_texto('atribuicao') }}                            as atribuicao,
    {{ limpar_texto('empresa') }}                               as empresa,
    {{ so_digitos('cnpj') }}                                    as cnpj,
    {{ limpar_texto('endereco') }}                              as endereco,
    endereco                                                    as endereco_original,
    {{ limpar_texto('contribuinte') }}                          as contribuinte,
    {{ limpar_texto('empreendimento') }}                        as empreendimento,
    coalesce({{ numero_br('his1') }}, 0)::integer               as his1,
    coalesce({{ numero_br('his2') }}, 0)::integer               as his2,
    coalesce({{ numero_br('hmp') }}, 0)::integer                as hmp,
    {{ data_br('data_notificacao') }}                           as data_notificacao,
    _linha, _arquivo, _carga_id
from dedup
where _ordem = 1
