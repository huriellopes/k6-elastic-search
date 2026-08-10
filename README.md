# k6 — testes de carga no Elasticsearch

Projeto para rodar testes de carga (k6) contra um cluster Elasticsearch.
Pode apontar tanto para um servidor remoto quanto para uma instância
Elasticsearch **local já rodando no host** — configure o `.env` antes de
rodar.

Se o Elasticsearch alvo estiver rodando local no host (fora deste projeto),
o serviço `k6` do `docker-compose.yml` usa `network_mode: host` — assim ele
enxerga o `localhost` do host de dentro do container.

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
# não repita "run /scripts/es-search-test.js" — o entrypoint do serviço já inclui isso;
# passe só os argumentos extras, senão o k6 recebe o script duas vezes e erra.
docker compose run --rm k6 --vus 10 --duration 30s
```

Sem Docker, instalando o k6 nativo ([instruções oficiais](https://k6.io/docs/get-started/installation/)):

```bash
k6 run --env-file .env scripts/es-search-test.js
```

## O que o script faz

- **`setup()`**: chama `_cluster/health` e `${ES_INDEX}/_count` antes da carga,
  pra validar conectividade/credenciais e deixar claro no log qual índice e
  quantos documentos o teste está batendo.
- **Cenário `search_load`** (ligado por padrão): rampa 0→10→30 VUs, busca
  `multi_match` num índice, com thresholds de latência e taxa de erro (`<1%`).
  Os thresholds de latência são configuráveis via `ES_THRESHOLD_P95_MS`,
  `ES_THRESHOLD_P99_MS` e `ES_SEARCH_THRESHOLD_P95_MS` (padrão 500/1500/400ms,
  pensado pra cluster local pequeno — em cluster remoto/grande, com busca
  full-text pesada, sobrescreva com valores realistas via `.env`).
- **Cenário `bulk_write_load`** (desligado por padrão, `ENABLE_WRITE_SCENARIO=true`
  para ligar): indexa documentos de teste via `_bulk`. Só ative em índice que
  pode receber carga de escrita de teste.

Edite `scripts/es-search-test.js` para ajustar campos do `multi_match`
(`fields: [...]` em `searchScenario`) e o corpo do documento do bulk conforme
o mapping real do índice alvo.
