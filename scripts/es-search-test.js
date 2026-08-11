import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/* ============================================================
 * k6 load test — Elasticsearch
 * ------------------------------------------------------------
 * Preencha os valores via variáveis de ambiente na hora de rodar,
 * não precisa editar o script. Exemplo:
 *
 *   k6 run \
 *     -e ES_URL=https://SEU-HOST:9200 \
 *     -e ES_INDEX=SEU_INDICE \
 *     -e ES_AUTH_MODE=apikey \
 *     -e ES_API_KEY=SEU_API_KEY \
 *     k6-elasticsearch-load-test.js
 *
 * Ou com usuário/senha:
 *   k6 run -e ES_URL=... -e ES_INDEX=... \
 *     -e ES_AUTH_MODE=basic -e ES_USER=elastic -e ES_PASS=senha \
 *     k6-elasticsearch-load-test.js
 *
 * Outras variáveis aceitas (ver README.md para a lista completa):
 *   ES_INSECURE_SKIP_TLS_VERIFY, SEARCH_TERMS, ENABLE_WRITE_SCENARIO,
 *   ES_THRESHOLD_P95_MS, ES_THRESHOLD_P99_MS, ES_SEARCH_THRESHOLD_P95_MS
 * ============================================================ */

// ---------- Config vinda do ambiente (preencha na hora de rodar) ----------
const ES_URL = __ENV.ES_URL || 'https://CHANGE-ME:9200'; // host:porta do cluster
const ES_INDEX = __ENV.ES_INDEX || 'CHANGE-ME-index';    // índice alvo
const ES_AUTH_MODE = __ENV.ES_AUTH_MODE || 'apikey';     // 'apikey' | 'basic' | 'none'
const ES_API_KEY = __ENV.ES_API_KEY || '';               // usado se ES_AUTH_MODE=apikey
const ES_USER = __ENV.ES_USER || '';                     // usado se ES_AUTH_MODE=basic
const ES_PASS = __ENV.ES_PASS || '';                     // usado se ES_AUTH_MODE=basic

// Termos de busca de exemplo — troque pelos termos reais do seu domínio
const SEARCH_TERMS = (__ENV.SEARCH_TERMS || 'termo1,termo2,termo3').split(',');

// Liga/desliga o cenário de escrita (bulk index). Desligado por padrão
// porque grava dados no índice — só habilite em ambiente que pode receber carga de escrita.
const ENABLE_WRITE_SCENARIO = (__ENV.ENABLE_WRITE_SCENARIO || 'false') === 'true';

// Pula validação do certificado TLS — útil contra cluster local com certificado autoassinado.
const ES_INSECURE_SKIP_TLS_VERIFY = (__ENV.ES_INSECURE_SKIP_TLS_VERIFY || 'false') === 'true';

// Thresholds de latência (ms) — os padrões abaixo servem pra cluster local pequeno.
// Contra um cluster remoto/grande, sobrescreva via env (ex: buscas em índice com
// milhões de docs e análise de texto legitimamente levam segundos, não ms).
const THRESHOLD_P95_MS = Number(__ENV.ES_THRESHOLD_P95_MS || 500);
const THRESHOLD_P99_MS = Number(__ENV.ES_THRESHOLD_P99_MS || 1500);
const SEARCH_THRESHOLD_P95_MS = Number(__ENV.ES_SEARCH_THRESHOLD_P95_MS || 400);

// ---------- Headers de autenticação ----------
function authHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (ES_AUTH_MODE === 'apikey' && ES_API_KEY) {
    headers['Authorization'] = `ApiKey ${ES_API_KEY}`;
  } else if (ES_AUTH_MODE === 'basic' && ES_USER) {
    const token = encoding_b64(`${ES_USER}:${ES_PASS}`);
    headers['Authorization'] = `Basic ${token}`;
  }
  return headers;
}

// k6 não tem Buffer; usa o encoding nativo do k6
import encoding from 'k6/encoding';
function encoding_b64(str) {
  return encoding.b64encode(str);
}

// ---------- Métricas customizadas ----------
const searchErrorRate = new Rate('es_search_errors');
const searchDuration = new Trend('es_search_duration', true);
const bulkErrorRate = new Rate('es_bulk_errors');

// ---------- Opções do teste ----------
export const options = {
  insecureSkipTLSVerify: ES_INSECURE_SKIP_TLS_VERIFY,
  scenarios: {
    // Cenário principal: buscas (read-heavy, é o padrão de uso mais comum em ES)
    search_load: {
      executor: 'ramping-vus',
      exec: 'searchScenario',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 10 },  // aquecimento
        { duration: '1m', target: 30 },   // carga moderada
        { duration: '2m', target: 30 },   // sustentação — ajuste target/tempo conforme SLA
        { duration: '30s', target: 0 },   // resfriamento
      ],
      gracefulRampDown: '10s',
    },
    // Cenário opcional de escrita (bulk index) — só roda se ENABLE_WRITE_SCENARIO=true
    ...(ENABLE_WRITE_SCENARIO && {
      bulk_write_load: {
        executor: 'constant-vus',
        exec: 'bulkScenario',
        vus: 5,
        duration: '2m',
      },
    }),
  },
  thresholds: {
    // SLA gerais — ajustáveis via ES_THRESHOLD_P95_MS / ES_THRESHOLD_P99_MS / ES_SEARCH_THRESHOLD_P95_MS
    http_req_duration: [`p(95)<${THRESHOLD_P95_MS}`, `p(99)<${THRESHOLD_P99_MS}`],
    http_req_failed: ['rate<0.01'],
    es_search_errors: ['rate<0.01'],
    es_search_duration: [`p(95)<${SEARCH_THRESHOLD_P95_MS}`],
  },
};

// ---------- Cenário: busca (leitura) ----------
export function searchScenario() {
  group('elasticsearch search', () => {
    const term = SEARCH_TERMS[Math.floor(Math.random() * SEARCH_TERMS.length)];

    const query = {
      query: {
        multi_match: {
          query: term,
          // texto do documento judicial (PJe/eproc/SIAP) — de propósito NÃO inclui
          // campos de parte/processo (partes_*, representantes_*), que são dado sensível
          fields: ['documento.texto'],
        },
      },
      size: 20,
    };

    const res = http.post(
      `${ES_URL}/${ES_INDEX}/_search`,
      JSON.stringify(query),
      { headers: authHeaders(), tags: { name: 'es_search' } }
    );

    const ok = check(res, {
      'status é 200': (r) => r.status === 200,
      'sem campo error no corpo': (r) => {
        try {
          return !JSON.parse(r.body).error;
        } catch (e) {
          return false;
        }
      },
    });

    searchErrorRate.add(!ok);
    searchDuration.add(res.timings.duration);
  });

  sleep(1);
}

// Export default: usado quando --vus/--duration são passados via CLI, o que
// substitui inteiramente os `scenarios` acima e faz o k6 exigir uma função "default".
export default function () {
  searchScenario();
}

// ---------- Cenário: bulk index (escrita) — opcional ----------
export function bulkScenario() {
  group('elasticsearch bulk index', () => {
    const doc = {
      // Troque pelos campos reais do seu documento
      timestamp: new Date().toISOString(),
      valor_exemplo: Math.random(),
      origem: 'k6-load-test',
    };

    // Formato NDJSON exigido pela API _bulk
    const bulkBody =
      JSON.stringify({ index: { _index: ES_INDEX } }) + '\n' +
      JSON.stringify(doc) + '\n';

    const res = http.post(`${ES_URL}/_bulk`, bulkBody, {
      headers: { ...authHeaders(), 'Content-Type': 'application/x-ndjson' },
      tags: { name: 'es_bulk' },
    });

    const ok = check(res, {
      'status é 200': (r) => r.status === 200,
      'sem erro no bulk': (r) => {
        try {
          return JSON.parse(r.body).errors === false;
        } catch (e) {
          return false;
        }
      },
    });

    bulkErrorRate.add(!ok);
  });

  sleep(1);
}

// ---------- Setup: valida conectividade/health antes de começar a carga ----------
export function setup() {
  const res = http.get(`${ES_URL}/_cluster/health`, { headers: authHeaders() });
  if (res.status !== 200) {
    console.warn(
      `Aviso: _cluster/health retornou ${res.status}. Confira ES_URL/credenciais antes de interpretar os resultados.`
    );
  } else {
    console.log(`Cluster health: ${res.body}`);
  }

  // Mostra qual índice o teste vai bater e quantos documentos ele tem,
  // pra deixar claro contra o que os resultados foram medidos.
  const countRes = http.get(`${ES_URL}/${ES_INDEX}/_count`, { headers: authHeaders() });
  if (countRes.status !== 200) {
    console.warn(
      `Aviso: não foi possível contar documentos em "${ES_INDEX}" (status ${countRes.status}). Confira ES_INDEX.`
    );
  } else {
    const total = JSON.parse(countRes.body).count;
    console.log(`Índice alvo: "${ES_INDEX}" — ${total} documento(s)`);
  }
}
