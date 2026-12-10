{#
  O "agora" dos snapshots é a DATA DE REFERÊNCIA da carga (o dia que a planilha retrata),
  não o relógio da máquina. Assim um backfill de meses (Airflow ou pipeline.backfill)
  reconstrói o histórico com as datas certas, e reprocessar uma carga é idempotente.
#}
{% macro snapshot_get_time() -%}
  {%- if var('data_referencia', none) -%}
    cast('{{ var("data_referencia") }}' as timestamp)
  {%- else -%}
    {{ current_timestamp() }}
  {%- endif -%}
{%- endmacro %}
