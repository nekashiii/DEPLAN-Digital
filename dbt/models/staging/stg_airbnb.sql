-- Processos Airbnb: 1 linha por unidade denunciada (um processo pode ter várias).
select
    {{ limpar_texto('sei') }}                                   as sei,
    {{ limpar_texto('nome') }}                                  as nome,
    {{ limpar_texto('empreendimento') }}                        as empreendimento,
    {{ limpar_texto('endereco') }}                              as endereco,
    endereco                                                    as endereco_original,
    {{ limpar_texto('unidade') }}                               as unidade,
    {{ numero_br('his1') }}::integer                            as his1,
    {{ numero_br('his2') }}::integer                            as his2,
    {{ numero_br('hmp') }}::integer                             as hmp,
    {{ data_br('data_notificacao') }}                           as data_notificacao,
    {{ limpar_texto('status') }}                                as status,
    {{ limpar_texto('obs') }}                                   as observacao,
    _linha, _arquivo, _carga_id
from {{ source('bronze', 'hishmp__airbnb') }}
where {{ sei_valido('sei') }}
