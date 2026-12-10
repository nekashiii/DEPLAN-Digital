# Dados de referência

`ruas_sp.csv`: ruas residenciais reais de São Paulo (nome + um ponto sobre o traçado + subprefeitura),
geradas uma vez por `python -m pipeline.tools.baixar_ruas_osm`.

Só a geografia é real. Os endereços dos dados de demo usam o nome da rua **sem número de imóvel**, e empresas,
CNPJs, processos e multas continuam fictícios: nenhuma multa inventada aponta para um prédio que existe.

Dados © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright), licença ODbL.
Sem este arquivo o pipeline continua funcionando, com ruas inventadas e pontos sorteados dentro das subprefeituras.
