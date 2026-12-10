{#
  Macros de limpeza usadas na camada silver.
  Todas recebem uma coluna de TEXTO cru da bronze.
#}

{# tira \xa0, espaços duplos e bordas; vazio, "-" e erros do Excel viram NULL #}
{% macro limpar_texto(col) -%}
  nullif(nullif(nullif(nullif(
    trim(regexp_replace(replace({{ col }}, chr(160), ' '), '\s+', ' ', 'g')),
  ''), '-'), '#REF!'), '#N/D')
{%- endmacro %}

{# texto para comparar: sem acento, maiúsculo #}
{% macro normalizar(col) -%}
  upper(strip_accents({{ limpar_texto(col) }}))
{%- endmacro %}

{# número em qualquer formato: 1234.5 | "R$ 1.234,56" | "#REF!" -> DOUBLE ou NULL #}
{% macro numero_br(col) -%}
  (case
     when {{ col }} is null then null
     when {{ col }} like '%,%'
       then try_cast(replace(replace(regexp_replace({{ col }}, '[R$\s' || chr(160) || ']', '', 'g'), '.', ''), ',', '.') as double)
     else try_cast(regexp_replace({{ col }}, '[R$\s' || chr(160) || ']', '', 'g') as double)
   end)
{%- endmacro %}

{#
  Data em qualquer um dos formatos que aparecem nas planilhas:
  "2025-04-09" (data do Excel), "22/08/2025" e "8/27/2025".
  "ordem" diz como ler o texto ambíguo da coluna: 'dmy' (padrão BR) ou 'mdy'
  (a aba "Multas Cobradas" é preenchida no formato americano).
#}
{% macro data_br(col, ordem='dmy') -%}
  cast(coalesce(
    try_strptime({{ limpar_texto(col) }}, '%Y-%m-%d'),
    try_strptime({{ limpar_texto(col) }}, '%Y-%m-%d %H:%M:%S'),
    try_strptime({{ limpar_texto(col) }}, '{{ "%m/%d/%Y" if ordem == "mdy" else "%d/%m/%Y" }}')
  ) as date)
{%- endmacro %}

{# nº de processo SEI válido: 6014.2025/0001234-5 #}
{% macro sei_valido(col) -%}
  coalesce(regexp_full_match({{ limpar_texto(col) }}, '\d{4}\.\d{4}/\d{6,8}-\d'), false)
{%- endmacro %}

{# só os dígitos (CNPJ/CPF) #}
{% macro so_digitos(col) -%}
  nullif(regexp_replace(coalesce({{ col }}, ''), '\D', '', 'g'), '')
{%- endmacro %}
