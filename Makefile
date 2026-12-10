PY ?= python

.PHONY: setup dados pipeline historico dbt-docs testes app airflow-up airflow-down limpar

setup:            ## instala as dependências
	$(PY) -m pip install -r requirements.txt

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

app:              ## sobe o site em http://localhost:5000
	$(PY) app/app.py

airflow-up:       ## Airflow em http://localhost:8080 + dashboard em http://localhost:5000
	docker compose up -d --build

airflow-down:
	docker compose down

limpar:
	rm -rf data/warehouse data/gold data/raw/*.xlsx dbt/target dbt/logs
