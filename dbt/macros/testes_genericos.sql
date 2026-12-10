{% test nao_negativo(model, column_name) %}
select * from {{ model }} where {{ column_name }} < 0
{% endtest %}

{% test linha_unica(model) %}
select count(*) as n from {{ model }} having count(*) <> 1
{% endtest %}

{# CNPJ com 14 dígitos (nulos passam) #}
{% test tamanho_exato(model, column_name, length) %}
select * from {{ model }} where {{ column_name }} is not null and length({{ column_name }}) <> {{ length }}
{% endtest %}
