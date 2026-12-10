-- Processos Dação em pagamento: processo-mãe + processos dos terrenistas.
select
    case when {{ sei_valido('sei_mae') }} then {{ limpar_texto('sei_mae') }} end               as sei_mae,
    case when {{ sei_valido('sei_terrenista') }} then {{ limpar_texto('sei_terrenista') }} end as sei_terrenista,
    {{ limpar_texto('nome') }}                                  as nome,
    {{ limpar_texto('empreendimento') }}                        as empreendimento,
    {{ limpar_texto('endereco') }}                              as endereco,
    endereco                                                    as endereco_original,
    {{ limpar_texto('unidade') }}                               as unidade,
    {{ numero_br('his1') }}::integer                            as his1,
    {{ numero_br('his2') }}::integer                            as his2,
    {{ numero_br('hmp') }}::integer                             as hmp,
    {{ data_br('data_notificacao') }}                           as data_notificacao,
    {{ limpar_texto('obs') }}                                   as observacao,
    _linha, _arquivo, _carga_id
from {{ source('bronze', 'hishmp__dacao') }}
where {{ sei_valido('sei_mae') }} or {{ sei_valido('sei_terrenista') }}
