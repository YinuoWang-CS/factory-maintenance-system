// 压力测试：k6 run load/load.js
// 两种压力同时来：50 个人一直在用网页；网关每秒发 20 批数据（每批 200 条，一共每秒 4,000 条读数）
import { check } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3001';
const KEY = __ENV.INGEST_API_KEY || 'dev-gateway-key';
const conflicts = new Counter('claim_conflicts');              // 抢单失败的次数（正常现象，不算错误）

export const options = {
  scenarios: {
    people: { executor: 'constant-vus', vus: 50, duration: '30s', exec: 'people' },
    gateway: { executor: 'constant-arrival-rate', rate: 20, timeUnit: '1s', duration: '30s', preAllocatedVUs: 20, exec: 'gateway' },
  },
  thresholds: {                                                // 达不到，k6 就会报告失败
    'http_req_duration{name:list}': ['p(95)<300'],
    'http_req_duration{name:claim}': ['p(95)<500'],
    'http_req_duration{name:ingest}': ['p(95)<500'],
    checks: ['rate>0.999'],
  },
};

export function setup() {
  const login = (username) => {
    const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ username, password: 'demo1234' }), { headers: { 'content-type': 'application/json' } });
    return `token=${res.cookies.token[0].value}`;
  };
  return { operator: login('operator'), technician: login('technician'), run: Date.now().toString(36) };
}

const as = (cookie, name) => ({ headers: { cookie, 'content-type': 'application/json' }, tags: { name }, cookies: {} });

export function people({ operator, technician }) {
  http.cookieJar().clear(BASE);
  check(http.get(`${BASE}/api/work-orders?limit=50`, as(operator, 'list')), { '列表 200': (r) => r.status === 200 });
  if (__ITER % 5 !== 0) return;                                // 看得多，写得少：每 5 次浏览，报修一次
  const created = http.post(`${BASE}/api/work-orders`, JSON.stringify({ machineId: 1 + (__VU % 4), title: '压力测试', priority: 1 }), as(operator, 'create'));
  check(created, { '报修 201': (r) => r.status === 201 });
  const { id, version } = created.json();
  const body = JSON.stringify({ action: 'claim', version });
  // 两个人同时抢同一张单
  const both = http.batch([0, 1].map(() => ['POST', `${BASE}/api/work-orders/${id}/actions`, body, as(technician, 'claim')]));
  check(both, { '刚好一个人抢到': (rs) => rs.map((r) => r.status).sort().join() === '200,409' });
  conflicts.add(1);
}

export function gateway({ run }) {
  const readings = [];
  for (let i = 0; i < 200; i++) {
    readings.push({ machine: ['CNC-01', 'CNC-02', 'PRS-01', 'INJ-01'][i % 4], ts: new Date().toISOString(), temperature: 60, vibration: 1.5, parts: 0, defects: 0 });
  }
  const res = http.post(`${BASE}/api/ingest/batches`, JSON.stringify({ batchId: `load-${run}-${__VU}-${__ITER}`, readings, alarms: [] }),
    { headers: { 'content-type': 'application/json', 'x-api-key': KEY }, tags: { name: 'ingest' } });
  check(res, { '数据 202': (r) => r.status === 202 && r.json('duplicate') === false });
}
