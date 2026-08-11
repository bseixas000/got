import assert from 'node:assert/strict';

const base = process.env.TEST_BASE_URL || 'http://localhost:3199';
const password = process.env.TEST_ADMIN_PASSWORD || 'test-password';

async function request(path, { method = 'GET', body, token, form = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${path}`, {
    method, headers, body: body ? (form ? body : JSON.stringify(body)) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${typeof data === 'string' ? data : data?.error}`);
  return { data, response };
}

const login = await request('/api/admin/login', { method: 'POST', body: { password } });
const token = login.data.token;
assert.ok(token);

const suffix = String(Date.now()).slice(-2);
const code = `9${suffix}`;
await request('/api/admin/companies', { method: 'POST', token, body: { code, name: 'Empresa API Teste' } });

const form = new FormData();
form.set('title', 'Item API Teste');
form.set('price', '200');
form.set('companyCode', code);
form.set('status', 'published');
const created = await request('/api/admin/ads', { method: 'POST', token, body: form, form: true });
assert.equal(created.data.companyCode, code);
const publicAd = await request(`/api/ads/${created.data.id}`);
assert.equal('companyCode' in publicAd.data, false);
assert.equal('soldAt' in publicAd.data, false);

const sold = await request(`/api/admin/ads/${created.data.id}/sell`, {
  method: 'POST', token, body: { saleAmountCents: 20000, adjustmentCents: 0 },
});
assert.equal(sold.data.payableAmountCents, 20000);

const ledger = await request(`/api/admin/sales?company=${code}`, { token });
assert.equal(ledger.data.summary.itemCount, 1);

const reconciliation = await request('/api/admin/reconciliations', {
  method: 'POST', token, body: { saleIds: [sold.data.id] },
});
assert.equal(reconciliation.data.totalAmountCents, 20000);
await request(`/api/admin/reconciliations/${reconciliation.data.id}/ready`, { method: 'POST', token });
await request(`/api/admin/reconciliations/${reconciliation.data.id}/paid`, {
  method: 'POST', token, body: { paymentReference: 'API-PIX-TEST' },
});

const month = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
}).format(new Date()).slice(0, 7);
const report = await request(`/api/admin/reports/monthly?month=${month}`, { token });
assert.ok(report.data.overview.itemCount >= 1);
const csv = await request(`/api/admin/reports/monthly/${month}/companies/${code}.csv`, { token });
assert.match(csv.data, /Item API Teste/);
const closed = await request(`/api/admin/reports/monthly/${month}/close`, { method: 'POST', token });
assert.equal(closed.data.status, 'closed');
const frozen = await request(`/api/admin/reports/monthly?month=${month}`, { token });
assert.equal(frozen.data.status, 'closed');

console.log('admin API flow: ok');
