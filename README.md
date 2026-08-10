# k6 — testes de carga no Elasticsearch

Projeto para rodar testes de carga (k6) contra um cluster Elasticsearch.
Pode apontar tanto para um servidor remoto quanto para uma instância
Elasticsearch **local já rodando no host** — configure o `.env` antes de
rodar.

## Configuração atual (`.env`) — cluster local

O `.env` deste ambiente aponta para o Elasticsearch local que já está rodando
via Docker (containers `es01`/`kibana`/`logstash`, fora deste projeto),
em `https://localhost:9200`, com auth básica e certificado TLS autoassinado
(por isso `ES_INSECURE_SKIP_TLS_VERIFY=true`). O índice de teste é
`bancocliente` (~10k docs, dataset público "Credit Card Customer Attrition"
via Logstash) e `SEARCH_TERMS` usa termos reais dos campos categóricos
(`Card_Category`, `Education_Level`, `Marital_Status`, `Attrition_Flag`).

O serviço `k6` do `docker-compose.yml` usa `network_mode: host` para
enxergar o `localhost:9200` do host de dentro do container.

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
