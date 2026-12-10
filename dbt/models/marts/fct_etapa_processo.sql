-- Fato: processo em cada etapa do fluxo sancionatório (abas do Resumo).
-- As abas do Resumo não têm endereço (só "Multas Totais" tem): o JOIN pelo nº do processo
-- com a planilha HIS/HMP traz CNPJ, endereço e subprefeitura para todas as etapas.
select
    r.etapa,
    r.processo,
    n.cnpj,
    coalesce(n.empresa, r.empresa)                      as empresa,
    n.empreendimento,
    coalesce(r.endereco, n.endereco)                    as endereco,
    r.unidades, r.unidades_multadas, r.valor_multa,
    r.status, r.status_texto, r.data_status,
    r.aplicada_publicada, r.contribuinte, r.fase_administrativa,
    r.data_encaminhamento, r.data_calculo, r.data_publicacao, r.data_cobranca, r.data_envio_smul,
    coalesce(ge.lat, n.lat)                             as lat,
    coalesce(ge.lon, n.lon)                             as lon,
    coalesce(ge.subprefeitura, n.subprefeitura)         as subprefeitura,
    coalesce(s.subprefeitura_nome, 'Não localizado')    as subprefeitura_nome,
    n.sei is not null                                   as tem_notificacao,
    r._linha
from {{ ref('stg_resumo_etapas') }} r
left join {{ ref('fct_notificacao') }} n on n.sei = r.processo
left join {{ ref('int_geo_enderecos') }} ge on ge.endereco_original = r.endereco
left join {{ ref('dim_subprefeitura') }} s on s.subprefeitura = coalesce(ge.subprefeitura, n.subprefeitura)
