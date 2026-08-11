import assert from 'node:assert/strict';
import * as db from '../server/db.js';

await db._reset();
const company = db.createCompany({ code: '002', name: 'Fornecedor Teste' });
assert.equal(company.code, '002');

const ad = db.createAd({ title: 'Notebook de teste', price: 1500, companyCode: company.code, status: 'published' });
assert.match(ad.ref, /^NNB-\d{6}$/);

const sale = db.confirmSale(ad.id, { saleAmountCents: 145000, adjustmentCents: -5000, adjustmentReason: 'Desconto comercial' });
assert.equal(sale.payableAmountCents, 140000);
assert.equal(db.getAd(ad.id).status, 'published');
assert.ok(db.getAd(ad.id).soldAt);

let ledger = db.listSales({ company: '002' });
assert.equal(ledger.summary.itemCount, 1);
assert.equal(ledger.summary.payableAmountCents, 140000);
assert.equal(ledger.sales[0].reconciliationState, 'pending');

let batch = db.createReconciliation({ saleIds: [sale.id], notes: 'Fechamento de teste' });
assert.equal(batch.totalAmountCents, 140000);
assert.equal(batch.pixKeySnapshot, '+5541999401607');
batch = db.updateReconciliationStatus(batch.id, 'ready');
batch = db.updateReconciliationStatus(batch.id, 'paid', { paymentReference: 'PIX-TESTE' });
assert.equal(batch.status, 'paid');

ledger = db.listSales({ company: '002' });
assert.equal(ledger.sales[0].reconciliationState, 'paid');

const month = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
}).format(new Date()).slice(0, 7);
const preview = db.getMonthlyReport(month);
assert.equal(preview.overview.itemCount, 1);
assert.equal(preview.overview.paidAmountCents, 140000);

const closed = db.generateMonthlyReport(month, { close: true });
assert.equal(closed.status, 'closed');
assert.equal(closed.byCompany[0].companyCode, '002');
assert.equal(db.getMonthlyReport(month).status, 'closed');

console.log('finance flow: ok');
