{# usa o schema exato (bronze/silver/gold) em vez de "main_silver" #}
{% macro generate_schema_name(custom_schema_name, node) -%}
  {{ custom_schema_name if custom_schema_name else target.schema }}
{%- endmacro %}
