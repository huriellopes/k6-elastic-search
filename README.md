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

Variáveis disponíveis (ver `.env.example` para os valores padrão):

| Variável | Obrigatória | Descrição |
|---|---|---|
| `ES_URL` | sim | Host:porta do cluster, ex: `https://host:9200` |
| `ES_INDEX` | sim | Índice ou padrão alvo, ex: `meu-indice` ou `meu-indice-*` |
| `ES_AUTH_MODE` | sim | `apikey` \| `basic` \| `none` |
| `ES_API_KEY` | se `apikey` | Chave de API |
| `ES_USER` / `ES_PASS` | se `basic` | Usuário/senha |
| `ES_INSECURE_SKIP_TLS_VERIFY` | não | `true` pula validação do certificado TLS — só pra cluster local com certificado autoassinado, nunca contra remoto/produção |
| `SEARCH_TERMS` | não | Termos de busca, separados por vírgula, usados no `multi_match` |
| `ENABLE_WRITE_SCENARIO` | não | `true` liga o cenário de escrita (`_bulk`) — grava dados no índice |
| `ES_THRESHOLD_P95_MS` / `ES_THRESHOLD_P99_MS` | não | Thresholds de latência HTTP geral (ms). Padrão 500/1500 |
| `ES_SEARCH_THRESHOLD_P95_MS` | não | Threshold de latência da busca (ms). Padrão 400 |

Os thresholds padrão são pensados pra cluster local pequeno. Contra um
cluster remoto/grande — sobretudo com busca full-text pesada — ajuste-os
para valores realistas, senão o teste sempre vai "falhar" mesmo com o
cluster respondendo normalmente.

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
# k6 não tem flag "--env-file" — carrega as vars do .env no shell antes de rodar
# (k6 lê variáveis de ambiente reais automaticamente por padrão)
set -a && source .env && set +a
k6 run scripts/es-search-test.js
```

## O que o script faz

- **`setup()`**: chama `_cluster/health` e `${ES_INDEX}/_count` antes da carga,
  pra validar conectividade/credenciais e deixar claro no log qual índice e
  quantos documentos o teste está batendo.
- **Cenário `search_load`** (ligado por padrão): rampa 0→10→30 VUs, busca
  `multi_match` num índice, com thresholds de latência (configuráveis, ver
  tabela de variáveis acima) e taxa de erro (`<1%`).
- **Cenário `bulk_write_load`** (desligado por padrão, `ENABLE_WRITE_SCENARIO=true`
  para ligar): indexa documentos de teste via `_bulk`. Só ative em índice que
  pode receber carga de escrita de teste.

Edite `scripts/es-search-test.js` para ajustar campos do `multi_match`
(`fields: [...]` em `searchScenario`) e o corpo do documento do bulk conforme
o mapping real do índice alvo.

## Métricas customizadas

Além das métricas padrão do k6 (`http_req_duration`, `http_req_failed`, etc.),
o script expõe:

- `es_search_duration` — latência só das buscas (`multi_match`), sem o `sleep(1)` entre iterações.
- `es_search_errors` — taxa de buscas com status ≠ 200 ou com campo `error` no corpo.
- `es_bulk_errors` — mesma ideia, pro cenário de escrita (`_bulk`).

## Cuidados

- **Nunca commite o `.env` preenchido** (já está no `.gitignore`) — costuma ter
  credenciais reais.
- Antes de rodar contra um cluster remoto, confirme que você tem autorização
  pra gerar carga nele — mesmo um teste "leve" consome recursos de um cluster
  que pode ser compartilhado ou estar em produção.
- Se o índice tiver dado sensível (ex: dado pessoal), evite usar valores reais
  desses campos como `SEARCH_TERMS` — prefira termos genéricos que não sejam
  PII, e não inclua esses campos no `fields` do `multi_match`.
- `ENABLE_WRITE_SCENARIO=true` grava documentos de teste via `_bulk` — só
  ative em índice descartável/de teste.
