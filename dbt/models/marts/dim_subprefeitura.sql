select codigo as subprefeitura, nome as subprefeitura_nome from {{ ref('subprefeituras') }}
