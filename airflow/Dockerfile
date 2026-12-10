# Imagem do Airflow com o pipeline SEHAB.
# O dbt fica num virtualenv separado (recomendação do Cosmos: evita conflito de dependências com o Airflow).
FROM apache/airflow:3.1.5-python3.12

ARG DUCKDB_VERSION=2.0.1
ARG DBT_DUCKDB_VERSION=1.11.1
ARG COSMOS_VERSION=1.16.0

USER airflow
RUN pip install --no-cache-dir \
        "apache-airflow==${AIRFLOW_VERSION}" \
        "astronomer-cosmos==${COSMOS_VERSION}" \
        "duckdb==${DUCKDB_VERSION}" openpyxl faker requests \
 && python -m venv /opt/airflow/dbt-venv \
 && /opt/airflow/dbt-venv/bin/pip install --no-cache-dir "dbt-duckdb==${DBT_DUCKDB_VERSION}" "duckdb==${DUCKDB_VERSION}"

ENV SEHAB_HOME=/opt/sehab \
    PYTHONPATH=/opt/sehab \
    DBT_EXECUTABLE=/opt/airflow/dbt-venv/bin/dbt \
    DUCKDB_PATH=/opt/sehab/data/warehouse/sehab.duckdb \
    DO_NOT_TRACK=1

COPY --chown=airflow:root pipeline /opt/sehab/pipeline
COPY --chown=airflow:root dbt /opt/sehab/dbt
COPY --chown=airflow:root airflow/dags /opt/airflow/dags

# manifest do dbt já na imagem: o Cosmos monta a DAG sem rodar `dbt ls` a cada parse
RUN cd /opt/sehab/dbt && DUCKDB_PATH=/tmp/parse.duckdb ${DBT_EXECUTABLE} parse --profiles-dir . --quiet
