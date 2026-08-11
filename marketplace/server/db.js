// Persistencia local em JSON. Mantem paridade funcional com o backend Supabase,
// inclusive o razao de vendas, conciliacoes e fechamentos mensais.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from './config.js';

const DEFAULT_COMPANY = { code: '001', name: 'Empresa 001', notes: '', createdAt: null };
const EMPTY = {
  ads: [],
  companies: [],
  sales: [],
  reconciliationBatches: [],
  reconciliationItems: [],
  monthlyClosings: [],
  monthlyClosingCompanies: [],
  monthlyClosingItems: [],
  auditLog: [],
  meta: { version: 2, nextRef: 1 },
};

let state = null;
let writeChain = Promise.resolve();
const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function ensureDirs() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
}

function normalizeState(parsed = {}) {
  const next = structuredClone(EMPTY);
  for (const key of Object.keys(next)) {
    if (Array.isArray(next[key])) next[key] = Array.isArray(parsed[key]) ? parsed[key] : [];
  }
  next.meta = { ...EMPTY.meta, ...(parsed.meta || {}) };
  if (!next.companies.length) next.companies.push({ ...DEFAULT_COMPANY, createdAt: nowIso() });
  const highestRef = next.ads.reduce((max, ad) => {
    const n = Number(String(ad.ref || '').match(/(\d+)$/)?.[1]);
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 0);
  next.meta.nextRef = Math.max(Number(next.meta.nextRef) || 1, highestRef + 1);
  return next;
}

function load() {
  ensureDirs();
  try {
    state = normalizeState(JSON.parse(fs.readFileSync(config.dbFile, 'utf8')));
  } catch {
    state = normalizeState();
  }
  return state;
}

function db() {
  if (!state) load();
  return state;
}

function persist() {
  const snapshot = JSON.stringify(db(), null, 2);
  writeChain = writeChain.then(() => {
    const tmp = `${config.dbFile}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, snapshot);
      fs.renameSync(tmp, config.dbFile);
    } catch (err) {
      console.error('[db] falha ao gravar:', err.message);
      try { fs.rmSync(tmp, { force: true }); } catch {}
    }
  });
  return writeChain;
}

function audit(action, entityType, entityId, details = {}) {
  db().auditLog.push({ id: newId(), action, entityType, entityId, details, createdAt: nowIso() });
}

function nextRef() {
  const value = db().meta.nextRef++;
  return `NNB-${String(value).padStart(6, '0')}`;
}

function requireCompany(code) {
  if (!/^\d{3}$/.test(String(code || ''))) throw httpError('Empresa invalida', 422);
  const company = db().companies.find((c) => c.code === code);
  if (!company) throw httpError('Empresa nao encontrada', 422);
  return company;
}

function cents(value, field = 'Valor') {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw httpError(`${field} invalido`, 422);
  return n;
}

function monthBounds(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) throw httpError('Mes invalido. Use YYYY-MM', 422);
  const [year, mon] = month.split('-').map(Number);
  const nextYear = mon === 12 ? year + 1 : year;
  const nextMonth = mon === 12 ? 1 : mon + 1;
  return {
    from: new Date(`${month}-01T00:00:00-03:00`).toISOString(),
    to: new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00-03:00`).toISOString(),
  };
}

// ---- Anuncios -----------------------------------------------------------

export function listAds({ status, search, category, source, company, sort = 'recent' } = {}) {
  let ads = db().ads.slice();
  if (status) {
    const set = new Set(Array.isArray(status) ? status : [status]);
    ads = ads.filter((a) => set.has(a.status));
  }
  if (source) ads = ads.filter((a) => a.source === source);
  if (company) ads = ads.filter((a) => a.companyCode === company);
  if (category) ads = ads.filter((a) => (a.category || '').toLowerCase() === category.toLowerCase());
  if (search) {
    const q = search.toLowerCase();
    ads = ads.filter((a) => [a.ref, a.title, a.description, a.category].some((v) => String(v || '').toLowerCase().includes(q)));
  }
  switch (sort) {
    case 'price_asc': ads.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity)); break;
    case 'price_desc': ads.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity)); break;
    case 'oldest': ads.sort((a, b) => a.createdAt.localeCompare(b.createdAt)); break;
    default: ads.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return ads;
}

export function getAd(id) {
  return db().ads.find((a) => a.id === id) || null;
}

export function createAd(data = {}) {
  const ts = nowIso();
  if (data.companyCode) requireCompany(data.companyCode);
  const ad = {
    id: newId(), ref: nextRef(), title: data.title?.trim() || 'Anuncio sem titulo',
    price: typeof data.price === 'number' && !Number.isNaN(data.price) ? data.price : null,
    priceText: data.priceText || (typeof data.price === 'number' ? String(data.price) : ''),
    currency: data.currency || config.currency, description: data.description?.trim() || '',
    category: data.category?.trim() || null, contact: data.contact?.trim() || null,
    companyCode: data.companyCode || null, images: Array.isArray(data.images) ? data.images.filter(Boolean) : [],
    status: data.status || 'backlog', source: data.source || 'manual', sourceMeta: data.sourceMeta || null,
    createdAt: ts, updatedAt: ts, publishedAt: data.status === 'published' ? ts : null, soldAt: null,
  };
  db().ads.push(ad);
  persist();
  return ad;
}

export function updateAd(id, patch = {}) {
  const ad = getAd(id);
  if (!ad) return null;
  if ('companyCode' in patch && patch.companyCode) requireCompany(patch.companyCode);
  const allowed = ['title', 'price', 'priceText', 'currency', 'description', 'category', 'contact', 'images', 'status', 'companyCode'];
  for (const key of allowed) if (key in patch) ad[key] = patch[key] === '' && key === 'companyCode' ? null : patch[key];
  if (patch.status === 'published' && !ad.publishedAt) ad.publishedAt = nowIso();
  ad.updatedAt = nowIso();
  persist();
  return ad;
}

export function deleteAd(id) {
  if (db().sales.some((s) => s.adId === id)) throw httpError('Anuncio vendido faz parte do razao e nao pode ser excluido', 409);
  const idx = db().ads.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = db().ads.splice(idx, 1);
  persist();
  return removed;
}

export function addImages(id, relPaths = []) {
  const ad = getAd(id);
  if (!ad) return null;
  ad.images.push(...relPaths.filter(Boolean));
  ad.updatedAt = nowIso();
  persist();
  return ad;
}

export function stats() {
  const ads = db().ads;
  const by = (s) => ads.filter((a) => a.status === s).length;
  return { total: ads.length, backlog: by('backlog'), published: by('published'), rejected: by('rejected'), archived: by('archived'), sold: by('sold') };
}

export function categories() {
  return [...new Set(db().ads.filter((a) => a.category && a.status === 'published').map((a) => a.category))].sort((a, b) => a.localeCompare(b));
}

// ---- Empresas -----------------------------------------------------------

export function listCompanies() {
  return db().companies.map((c) => ({ ...c, adCount: db().ads.filter((a) => a.companyCode === c.code).length })).sort((a, b) => a.code.localeCompare(b.code));
}

export function createCompany(data = {}) {
  const code = String(data.code || '').trim();
  const name = String(data.name || '').trim();
  if (!/^\d{3}$/.test(code)) throw httpError('Codigo deve ter 3 digitos', 422);
  if (!name) throw httpError('Nome da empresa e obrigatorio', 422);
  if (db().companies.some((c) => c.code === code)) throw httpError('Codigo de empresa ja existe', 409);
  const company = { code, name, notes: String(data.notes || '').trim(), createdAt: nowIso() };
  db().companies.push(company); audit('company.created', 'company', code); persist(); return company;
}

export function updateCompany(code, patch = {}) {
  const company = requireCompany(code);
  if ('name' in patch) {
    const name = String(patch.name || '').trim();
    if (!name) throw httpError('Nome da empresa e obrigatorio', 422);
    company.name = name;
  }
  if ('notes' in patch) company.notes = String(patch.notes || '').trim();
  audit('company.updated', 'company', code); persist(); return company;
}

export function deleteCompany(code) {
  requireCompany(code);
  if (db().ads.some((a) => a.companyCode === code) || db().sales.some((s) => s.companyCode === code)) throw httpError('Empresa possui itens vinculados', 409);
  db().companies = db().companies.filter((c) => c.code !== code);
  audit('company.deleted', 'company', code); persist(); return true;
}

// ---- Vendas e conciliacao ----------------------------------------------

function reconciliationForSale(saleId) {
  const link = db().reconciliationItems.find((i) => i.saleId === saleId && db().reconciliationBatches.some((b) => b.id === i.batchId && b.status !== 'cancelled'));
  if (!link) return { reconciliationState: 'pending', reconciliationBatchId: null };
  const batch = db().reconciliationBatches.find((b) => b.id === link.batchId);
  return { reconciliationState: batch.status === 'paid' ? 'paid' : 'batched', reconciliationBatchId: batch.id };
}

function saleView(sale) {
  return { ...sale, payableAmountCents: sale.saleAmountCents + sale.adjustmentCents, ...reconciliationForSale(sale.id) };
}

export function confirmSale(adId, payload = {}) {
  const ad = getAd(adId);
  if (!ad) throw httpError('Anuncio nao encontrado', 404);
  const existing = db().sales.find((s) => s.adId === adId);
  if (existing) return saleView(existing);
  if (!['published', 'reserved'].includes(ad.status)) throw httpError('Somente anuncio publicado ou reservado pode ser vendido', 409);
  const company = requireCompany(ad.companyCode);
  const saleAmountCents = cents(payload.saleAmountCents, 'Valor da venda');
  const adjustmentCents = Number(payload.adjustmentCents || 0);
  if (!Number.isSafeInteger(adjustmentCents)) throw httpError('Ajuste invalido', 422);
  if (saleAmountCents + adjustmentCents < 0) throw httpError('Valor devido nao pode ser negativo', 422);
  const adjustmentReason = String(payload.adjustmentReason || '').trim();
  if (adjustmentCents !== 0 && !adjustmentReason) throw httpError('Justificativa do ajuste e obrigatoria', 422);
  const soldAt = nowIso();
  const sale = {
    id: newId(), adId, itemRef: ad.ref, itemTitleSnapshot: ad.title,
    companyCode: company.code, companyNameSnapshot: company.name, currency: 'BRL',
    saleAmountCents, adjustmentCents, adjustmentReason: adjustmentReason || null,
    soldAt, createdAt: soldAt,
  };
  db().sales.push(sale);
  Object.assign(ad, { status: 'sold', soldAt, updatedAt: soldAt, reservedByName: null, reservedByEmail: null, reservedByCpf: null, reservedUntil: null, reserveTxid: null });
  audit('sale.confirmed', 'sale', sale.id, { adId, saleAmountCents, adjustmentCents });
  persist(); return saleView(sale);
}

export function listSales({ company, from, to, state: saleStateFilter, month } = {}) {
  if (month) ({ from, to } = monthBounds(month));
  let sales = db().sales.map(saleView);
  if (company) sales = sales.filter((s) => s.companyCode === company);
  if (from) sales = sales.filter((s) => s.soldAt >= from);
  if (to) sales = sales.filter((s) => s.soldAt < to);
  if (saleStateFilter) sales = sales.filter((s) => s.reconciliationState === saleStateFilter);
  sales.sort((a, b) => b.soldAt.localeCompare(a.soldAt));
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  const companyMap = new Map();
  for (const sale of sales) {
    const row = companyMap.get(sale.companyCode) || { companyCode: sale.companyCode, companyName: sale.companyNameSnapshot, itemCount: 0, saleAmountCents: 0, adjustmentCents: 0, payableAmountCents: 0, pendingAmountCents: 0, batchedAmountCents: 0, paidAmountCents: 0 };
    row.itemCount++; row.saleAmountCents += sale.saleAmountCents; row.adjustmentCents += sale.adjustmentCents; row.payableAmountCents += sale.payableAmountCents;
    row[`${sale.reconciliationState}AmountCents`] += sale.payableAmountCents;
    companyMap.set(sale.companyCode, row);
  }
  return {
    summary: { itemCount: sales.length, saleAmountCents: sum(sales, 'saleAmountCents'), adjustmentCents: sum(sales, 'adjustmentCents'), payableAmountCents: sum(sales, 'payableAmountCents') },
    byCompany: [...companyMap.values()].sort((a, b) => a.companyCode.localeCompare(b.companyCode)), sales,
  };
}

export function createReconciliation({ saleIds, notes = '' } = {}) {
  const ids = [...new Set(Array.isArray(saleIds) ? saleIds : [])];
  if (!ids.length) throw httpError('Selecione ao menos uma venda', 422);
  const sales = ids.map((id) => db().sales.find((s) => s.id === id));
  if (sales.some((s) => !s)) throw httpError('Venda nao encontrada', 404);
  if (new Set(sales.map((s) => s.companyCode)).size !== 1) throw httpError('Um lote deve conter vendas de uma unica empresa', 422);
  if (sales.some((s) => reconciliationForSale(s.id).reconciliationState !== 'pending')) throw httpError('Uma das vendas ja esta em conciliacao', 409);
  const company = requireCompany(sales[0].companyCode);
  const ts = nowIso();
  const batch = { id: newId(), companyCode: company.code, companyNameSnapshot: company.name, currency: 'BRL', status: 'draft', itemCount: sales.length, totalAmountCents: sales.reduce((t, s) => t + s.saleAmountCents + s.adjustmentCents, 0), pixKeySnapshot: config.pix.key, notes: String(notes || '').trim(), readyAt: null, paidAt: null, paymentReference: null, createdAt: ts, updatedAt: ts };
  db().reconciliationBatches.push(batch);
  for (const sale of sales) db().reconciliationItems.push({ batchId: batch.id, saleId: sale.id });
  audit('reconciliation.created', 'reconciliation', batch.id, { saleIds: ids }); persist();
  return getReconciliation(batch.id);
}

export function listReconciliations({ company, status, month } = {}) {
  let rows = db().reconciliationBatches.slice();
  if (company) rows = rows.filter((b) => b.companyCode === company);
  if (status) rows = rows.filter((b) => b.status === status);
  if (month) { const { from, to } = monthBounds(month); rows = rows.filter((b) => b.createdAt >= from && b.createdAt < to); }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => getReconciliation(b.id));
}

export function getReconciliation(id) {
  const batch = db().reconciliationBatches.find((b) => b.id === id);
  if (!batch) return null;
  const ids = db().reconciliationItems.filter((i) => i.batchId === id).map((i) => i.saleId);
  return { ...batch, sales: ids.map((saleId) => db().sales.find((s) => s.id === saleId)).filter(Boolean).map(saleView) };
}

export function updateReconciliationStatus(id, status, payload = {}) {
  const batch = db().reconciliationBatches.find((b) => b.id === id);
  if (!batch) throw httpError('Lote nao encontrado', 404);
  if (status === 'ready' && batch.status !== 'draft') throw httpError('Somente lote em rascunho pode ficar pronto', 409);
  if (status === 'paid') {
    if (batch.status !== 'ready') throw httpError('Somente lote pronto pode ser pago', 409);
    const ref = String(payload.paymentReference || '').trim();
    if (!ref) throw httpError('Referencia do pagamento e obrigatoria', 422);
    const paidAt = payload.paidAt ? new Date(payload.paidAt) : new Date();
    if (Number.isNaN(paidAt.getTime())) throw httpError('Data de pagamento invalida', 422);
    batch.paymentReference = ref; batch.paidAt = paidAt.toISOString();
  }
  if (status === 'cancelled' && batch.status === 'paid') throw httpError('Lote pago nao pode ser cancelado', 409);
  batch.status = status; batch.updatedAt = nowIso();
  if (status === 'ready') batch.readyAt = batch.updatedAt;
  if (status === 'cancelled') db().reconciliationItems = db().reconciliationItems.filter((i) => i.batchId !== id);
  audit(`reconciliation.${status}`, 'reconciliation', id, payload); persist(); return getReconciliation(id);
}

// ---- Fechamentos mensais -----------------------------------------------

function buildMonthly(month) {
  const result = listSales({ month });
  const pendingAmountCents = result.byCompany.reduce((t, c) => t + c.pendingAmountCents, 0);
  const batchedAmountCents = result.byCompany.reduce((t, c) => t + c.batchedAmountCents, 0);
  const paidAmountCents = result.byCompany.reduce((t, c) => t + c.paidAmountCents, 0);
  return {
    referenceMonth: month, timezone: 'America/Sao_Paulo', status: 'preview',
    generatedAt: nowIso(), closedAt: null,
    overview: { ...result.summary, companyCount: result.byCompany.length, pendingAmountCents, batchedAmountCents, paidAmountCents },
    byCompany: result.byCompany, items: result.sales,
  };
}

function closingSnapshot(closing) {
  return {
    id: closing.id, referenceMonth: closing.referenceMonth, timezone: closing.timezone,
    status: closing.status, generatedAt: closing.generatedAt, closedAt: closing.closedAt,
    overview: closing.overview,
    byCompany: db().monthlyClosingCompanies.filter((r) => r.closingId === closing.id).map(({ closingId, ...r }) => r),
    items: db().monthlyClosingItems.filter((r) => r.closingId === closing.id).map(({ closingId, ...r }) => r),
  };
}

export function getMonthlyReport(month) {
  monthBounds(month);
  const closing = db().monthlyClosings.find((c) => c.referenceMonth === month);
  return closing?.status === 'closed' ? closingSnapshot(closing) : buildMonthly(month);
}

export function generateMonthlyReport(month, { close = false } = {}) {
  const existing = db().monthlyClosings.find((c) => c.referenceMonth === month);
  if (existing?.status === 'closed') throw httpError('Fechamento ja encerrado', 409);
  const live = buildMonthly(month);
  const closing = existing || { id: newId(), referenceMonth: month, timezone: live.timezone, createdAt: nowIso() };
  Object.assign(closing, { status: close ? 'closed' : 'draft', generatedAt: nowIso(), closedAt: close ? nowIso() : null, overview: live.overview, updatedAt: nowIso() });
  if (!existing) db().monthlyClosings.push(closing);
  db().monthlyClosingCompanies = db().monthlyClosingCompanies.filter((r) => r.closingId !== closing.id);
  db().monthlyClosingItems = db().monthlyClosingItems.filter((r) => r.closingId !== closing.id);
  db().monthlyClosingCompanies.push(...live.byCompany.map((r) => ({ closingId: closing.id, ...r })));
  db().monthlyClosingItems.push(...live.items.map((r) => ({ closingId: closing.id, ...r })));
  audit(close ? 'monthly_closing.closed' : 'monthly_closing.generated', 'monthly_closing', closing.id, { month });
  persist(); return closingSnapshot(closing);
}

// Exposto para testes/seed.
export function _reset() {
  state = normalizeState();
  return persist();
}
