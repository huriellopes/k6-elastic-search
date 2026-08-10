# k6 — testes de carga no Elasticsearch

Projeto para rodar testes de carga (k6) contra um cluster Elasticsearch que
fica em **outro servidor**. Nada aqui aponta para um host real — configure
o `.env` antes de rodar.

## Estrutura

```
.
├── docker-compose.yml     # roda o k6 via container grafana/k6, sem instalar nada no host
├── .env.example           # copie para .env e preencha
└── scripts/
    └── es-search-test.js  # cenário de busca (+ bulk opcional)
```

## Configurar

```bash
cp .env.example .env
vim .env   # preencha ES_URL, ES_INDEX, credenciais, termos de busca, etc.
```

## Rodar

Via Docker (recomendado — não precisa instalar k6 no host):

```bash
docker compose run --rm k6
```

Passando opções extras do k6 (ex.: sobrescrever VUs/duração pontualmente):

```bash
docker compose run --rm k6 run /scripts/es-search-test.js --vus 10 --duration 30s
```

Sem Docker, instalando o k6 nativo ([instruções oficiais](https://k6.io/docs/get-started/installation/)):

```bash
k6 run --env-file .env scripts/es-search-test.js
```

## O que o script faz

- **`setup()`**: chama `_cluster/health` antes da carga para validar
  conectividade/credenciais.
- **Cenário `search_load`** (ligado por padrão): rampa 0→10→30 VUs, busca
  `multi_match` num índice, com thresholds de latência (`p95<500ms`,
  `p99<1500ms`) e taxa de erro (`<1%`).
- **Cenário `bulk_write_load`** (desligado por padrão, `ENABLE_WRITE_SCENARIO=true`
  para ligar): indexa documentos de teste via `_bulk`. Só ative em índice que
  pode receber carga de escrita de teste.

Edite `scripts/es-search-test.js` para ajustar campos do `multi_match`,
o corpo do documento do bulk, os `stages` (VUs/duração) e os thresholds
conforme o SLA real do cluster.
