PY ?= python

.PHONY: setup lock dados pipeline historico dbt-docs testes lint app airflow-up airflow-down limpar

setup:            ## instala as dependências (versões travadas)
	$(PY) -m pip install -r requirements.txt

lock:             ## regera requirements.txt a partir de requirements.in (precisa do uv)
	uv pip compile requirements.in --universal --python-version 3.12 --no-header -o requirements.txt

dados:            ## só gera as planilhas fictícias em data/raw
	$(PY) -m pipeline.generate_fake_data

pipeline:         ## extract -> bronze -> geo -> dbt (silver/gold + testes) -> JSON do dashboard
	$(PY) -m pipeline.run

historico:        ## reconstrói o histórico (snapshots) rodando o pipeline em várias datas, em ordem
	$(PY) -m pipeline.backfill

dbt-docs:         ## documentação + grafo de linhagem do dbt em http://localhost:8080
	cd dbt && DUCKDB_PATH=../data/warehouse/sehab.duckdb dbt docs generate --profiles-dir . && dbt docs serve --profiles-dir .

testes:           ## testes unitários (pytest)
	$(PY) -m pytest -q

lint:             ## ruff (estilo/bugs comuns) + mypy (tipos), nas mesmas versões do CI
	uvx ruff@0.17.7 check .
	uvx mypy@2.4.1 --python-executable $(PY)

app:              ## sobe o site em http://localhost:5000
	$(PY) app/app.py

airflow-up:       ## Airflow em http://localhost:8080 + dashboard em http://localhost:5000
	docker compose up -d --build

airflow-down:
	docker compose down

limpar:
	rm -rf data/warehouse data/gold data/raw/*.xlsx dbt/target dbt/logs
