// Camada de persistencia simples baseada em um unico arquivo JSON.
// Zero dependencias nativas -> instala e roda em qualquer lugar.
// Escrita atomica (grava em arquivo temporario e renomeia) para evitar corrupcao.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

const EMPTY = {
  ads: [], reservations: [], tgDrafts: {}, events: [], companies: [],
  sales: [], reconciliationBatches: [], reconciliationItems: [],
  monthlyClosings: [], monthlyClosingCompanies: [], monthlyClosingItems: [], auditLog: [],
  meta: { version: 3, refSeq: 0 },
};

// Limite de eventos brutos guardados no arquivo JSON (modo local).
const MAX_EVENTS = 50000;

let state = null; // cache em memoria
let writeChain = Promise.resolve(); // serializa as gravacoes

function ensureDirs() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
}

function load() {
  ensureDirs();
  try {
    const raw = fs.readFileSync(config.dbFile, 'utf8');
    const parsed = JSON.parse(raw);
    state = {
      ...EMPTY,
      ...parsed,
      ads: Array.isArray(parsed.ads) ? parsed.ads : [],
      reservations: Array.isArray(parsed.reservations) ? parsed.reservations : [],
      tgDrafts: parsed.tgDrafts && typeof parsed.tgDrafts === 'object' ? parsed.tgDrafts : {},
      events: Array.isArray(parsed.events) ? parsed.events : [],
      companies: Array.isArray(parsed.companies) ? parsed.companies : [],
      sales: Array.isArray(parsed.sales) ? parsed.sales : [],
      reconciliationBatches: Array.isArray(parsed.reconciliationBatches) ? parsed.reconciliationBatches : [],
      reconciliationItems: Array.isArray(parsed.reconciliationItems) ? parsed.reconciliationItems : [],
      monthlyClosings: Array.isArray(parsed.monthlyClosings) ? parsed.monthlyClosings : [],
      monthlyClosingCompanies: Array.isArray(parsed.monthlyClosingCompanies) ? parsed.monthlyClosingCompanies : [],
      monthlyClosingItems: Array.isArray(parsed.monthlyClosingItems) ? parsed.monthlyClosingItems : [],
      auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
      meta: { ...EMPTY.meta, ...(parsed.meta || {}) },
    };
    // Compatibilidade com vendas registradas antes do razao financeiro.
    for (const ad of state.ads) {
      if (!ad.soldAt || !ad.companyCode || ad.price == null || state.sales.some((s) => s.adId === ad.id)) continue;
      const company = state.companies.find((c) => c.code === ad.companyCode);
      if (!company) continue;
      state.sales.push({
        id: crypto.randomUUID(), adId: ad.id, itemRef: ad.ref || ad.id,
        itemTitleSnapshot: ad.title, companyCode: company.code,
        companyNameSnapshot: company.name, currency: 'BRL',
        saleAmountCents: Math.round(Number(ad.price) * 100), adjustmentCents: 0,
        adjustmentReason: null, soldAt: ad.soldAt, createdAt: ad.soldAt,
      });
    }
  } catch {
    state = structuredClone(EMPTY);
  }
  return state;
}

function db() {
  if (!state) load();
  return state;
}

// Persiste o estado atual em disco de forma atomica e serializada.
function persist() {
  const snapshot = JSON.stringify(db(), null, 2);
  writeChain = writeChain.then(
    () =>
      new Promise((resolve) => {
        const tmp = config.dbFile + '.' + process.pid + '.tmp';
        try {
          fs.writeFileSync(tmp, snapshot);
          fs.renameSync(tmp, config.dbFile);
        } catch (err) {
          console.error('[db] falha ao gravar:', err.message);
          try {
            fs.rmSync(tmp, { force: true });
          } catch {}
        }
        resolve();
      })
  );
  return writeChain;
}

export function newId() {
  return crypto.randomUUID();
}

const nowIso = () => new Date().toISOString();

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function audit(action, entityType, entityId, details = {}) {
  db().auditLog.push({ id: newId(), action, entityType, entityId, details, createdAt: nowIso() });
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

// Gera o proximo codigo sequencial do anuncio: NNB-000001, NNB-000002, ...
function nextRef() {
  const d = db();
  d.meta.refSeq = (d.meta.refSeq || 0) + 1;
  return 'NNB-' + String(d.meta.refSeq).padStart(6, '0');
}

// ---- Operacoes sobre anuncios -------------------------------------------

export function listAds({ status, search, category, source, sort = 'recent', sold, from, to, company } = {}) {
  let ads = db().ads.slice();

  if (status) {
    const set = new Set(Array.isArray(status) ? status : [status]);
    ads = ads.filter((a) => set.has(a.status));
  }
  if (source) ads = ads.filter((a) => a.source === source);
  if (company) ads = ads.filter((a) => a.companyCode === company);
  if (category) ads = ads.filter((a) => (a.category || '').toLowerCase() === category.toLowerCase());
  if (sold === true) ads = ads.filter((a) => a.soldAt);
  else if (sold === false) ads = ads.filter((a) => !a.soldAt);
  if (from) ads = ads.filter((a) => a.createdAt >= from);
  if (to) ads = ads.filter((a) => a.createdAt <= to);
  if (search) {
    const q = search.toLowerCase();
    ads = ads.filter(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.description || '').toLowerCase().includes(q) ||
        (a.category || '').toLowerCase().includes(q) ||
        (a.ref || '').toLowerCase().includes(q)
    );
  }

  switch (sort) {
    case 'price_asc':
      ads.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
      break;
    case 'price_desc':
      ads.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
      break;
    case 'oldest':
      ads.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      break;
    case 'views':
      ads.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
      break;
    default: // recent
      ads.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return ads;
}

export function getAd(id) {
  return db().ads.find((a) => a.id === id) || null;
}

export function createAd(data = {}) {
  const ts = nowIso();
  const ad = {
    id: newId(),
    ref: data.ref || nextRef(),
    title: data.title?.trim() || 'Anuncio sem titulo',
    price: typeof data.price === 'number' && !Number.isNaN(data.price) ? data.price : null,
    priceText: data.priceText || (typeof data.price === 'number' ? String(data.price) : ''),
    currency: data.currency || config.currency,
    description: data.description?.trim() || '',
    category: data.category?.trim() || null,
    contact: data.contact?.trim() || null,
    images: Array.isArray(data.images) ? data.images.filter(Boolean) : [],
    status: data.status || 'backlog', // backlog | published | rejected | archived
    source: data.source || 'manual', // manual | telegram | email | whatsapp
    sourceMeta: data.sourceMeta || null,
    soldAt: data.soldAt || null,
    views: 0,
    companyCode: data.companyCode || null, // agrupador interno (nunca vai ao publico)
    createdAt: ts,
    updatedAt: ts,
    publishedAt: data.status === 'published' ? ts : null,
  };
  db().ads.push(ad);
  persist();
  return ad;
}

export function updateAd(id, patch = {}) {
  const ad = getAd(id);
  if (!ad) return null;

  const allowed = ['title', 'price', 'priceText', 'currency', 'description', 'category', 'contact', 'images', 'status', 'soldAt', 'companyCode'];
  for (const key of allowed) {
    if (key in patch) ad[key] = patch[key];
  }
  // Marca a data de publicacao na primeira vez que vira "published".
  if (patch.status === 'published' && !ad.publishedAt) ad.publishedAt = nowIso();
  ad.updatedAt = nowIso();
  persist();
  return ad;
}

export function deleteAd(id) {
  const d = db();
  if (d.sales.some((s) => s.adId === id)) throw httpError('Anuncio vendido faz parte do razao e nao pode ser excluido', 409);
  const idx = d.ads.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = d.ads.splice(idx, 1);
  // Remove tambem as reservas do anuncio.
  d.reservations = d.reservations.filter((r) => r.adId !== id);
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
  return {
    total: ads.length,
    backlog: by('backlog'),
    published: by('published'),
    rejected: by('rejected'),
    archived: by('archived'),
    sold: ads.filter((a) => a.soldAt).length,
  };
}

export function categories() {
  const set = new Set();
  for (const a of db().ads) if (a.category && a.status === 'published') set.add(a.category);
  return [...set].sort((a, b) => a.localeCompare(b));
}

// ---- Reservas -----------------------------------------------------------

export function createReservation(data = {}) {
  // Uma reserva ativa por anuncio (equivalente ao indice unico parcial do Postgres).
  if (activeReservation(data.adId)) {
    const err = new Error('Anuncio ja reservado');
    err.code = 'RESERVED';
    throw err;
  }
  const ts = nowIso();
  const reservation = {
    id: newId(),
    adId: data.adId,
    buyerName: data.buyerName || '',
    buyerEmail: data.buyerEmail || '',
    cpfMasked: data.cpfMasked || null, // NUNCA o CPF completo
    status: data.status || 'active', // active | released | confirmed | expired
    pixTxid: data.pixTxid || null,
    amount: typeof data.amount === 'number' ? data.amount : null,
    createdAt: ts,
    expiresAt: data.expiresAt,
  };
  db().reservations.push(reservation);
  persist();
  return reservation;
}

export function getReservation(id) {
  return db().reservations.find((r) => r.id === id) || null;
}

export function listReservations({ adId, status } = {}) {
  let rs = db().reservations.slice();
  if (adId) rs = rs.filter((r) => r.adId === adId);
  if (status) rs = rs.filter((r) => r.status === status);
  rs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return rs;
}

export function updateReservation(id, patch = {}) {
  const r = getReservation(id);
  if (!r) return null;
  if ('status' in patch) r.status = patch.status;
  persist();
  return r;
}

// Reserva ativa (nao expirada) de um anuncio, ou null.
export function activeReservation(adId) {
  const now = Date.now();
  return (
    db().reservations.find(
      (r) => r.adId === adId && r.status === 'active' && new Date(r.expiresAt).getTime() > now
    ) || null
  );
}

// Marca como expiradas as reservas ativas cujo prazo passou. Retorna a quantidade.
export function releaseExpiredReservations() {
  const now = Date.now();
  let n = 0;
  for (const r of db().reservations) {
    if (r.status === 'active' && new Date(r.expiresAt).getTime() <= now) {
      r.status = 'expired';
      n++;
    }
  }
  if (n) persist();
  return n;
}

// ---- Analytics ------------------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10);

// Incrementa o contador de visualizacoes de um anuncio.
export function incrementAdViews(id) {
  const ad = getAd(id);
  if (!ad) return null;
  ad.views = (ad.views || 0) + 1;
  persist();
  return ad.views;
}

// Registra um evento: pageview do catalogo ('pv') ou visualizacao de anuncio ('ad').
export function trackEvent({ type = 'pv', path = '', vid = '', sid = '', adId = null } = {}) {
  const events = db().events;
  events.push({
    type: String(type).slice(0, 10),
    path: String(path).slice(0, 200),
    vid: String(vid).slice(0, 40),
    sid: String(sid).slice(0, 40),
    adId: adId ? String(adId).slice(0, 40) : null,
    day: today(),
    ts: Date.now(),
  });
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  persist();
}

// Serie diaria de visualizacoes de UM anuncio (eventos type='ad').
export function adViewsSeries(adId, days = 30) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
  const cutoff = cutoffDate.toISOString().slice(0, 10);
  const counts = new Map();
  for (const e of db().events) {
    if (e.type === 'ad' && e.adId === adId && e.day >= cutoff) {
      counts.set(e.day, (counts.get(e.day) || 0) + 1);
    }
  }
  const byDay = [];
  for (let i = 0; i < days; i++) {
    const dt = new Date(cutoffDate);
    dt.setDate(cutoffDate.getDate() + i);
    const key = dt.toISOString().slice(0, 10);
    byDay.push({ day: key, views: counts.get(key) || 0 });
  }
  return byDay;
}

// Agrega os eventos dos ultimos N dias: serie diaria + totais + top anuncios.
export function analyticsSummary(days = 30) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
  const cutoff = cutoffDate.toISOString().slice(0, 10);

  // Somente pageviews do catalogo ('pv') — eventos 'ad' tem serie propria.
  const events = db().events.filter((e) => e.day >= cutoff && e.type === 'pv');

  const byDayMap = new Map();
  const totVids = new Set();
  const totSids = new Set();
  for (const e of events) {
    let d = byDayMap.get(e.day);
    if (!d) byDayMap.set(e.day, (d = { day: e.day, pageviews: 0, vids: new Set(), sids: new Set() }));
    d.pageviews++;
    if (e.vid) {
      d.vids.add(e.vid);
      totVids.add(e.vid);
    }
    if (e.sid) {
      d.sids.add(e.sid);
      totSids.add(e.sid);
    }
  }

  // Serie continua (dias sem evento aparecem com zero).
  const byDay = [];
  for (let i = 0; i < days; i++) {
    const dt = new Date(cutoffDate);
    dt.setDate(cutoffDate.getDate() + i);
    const key = dt.toISOString().slice(0, 10);
    const d = byDayMap.get(key);
    byDay.push({
      day: key,
      pageviews: d ? d.pageviews : 0,
      visitors: d ? d.vids.size : 0,
      sessions: d ? d.sids.size : 0,
    });
  }

  const sumRange = (n) => {
    const slice = byDay.slice(-n);
    const daysSet = new Set(slice.map((x) => x.day));
    const ev = events.filter((e) => daysSet.has(e.day));
    return {
      pageviews: slice.reduce((s, x) => s + x.pageviews, 0),
      visitors: new Set(ev.map((e) => e.vid).filter(Boolean)).size,
      sessions: new Set(ev.map((e) => e.sid).filter(Boolean)).size,
    };
  };

  const ads = db().ads;
  const topAds = ads
    .filter((a) => (a.views || 0) > 0)
    .sort((a, b) => (b.views || 0) - (a.views || 0))
    .slice(0, 10)
    .map((a) => ({ id: a.id, ref: a.ref, title: a.title, views: a.views || 0, status: a.status, soldAt: a.soldAt }));

  return {
    days,
    byDay,
    totals: {
      today: sumRange(1),
      last7: sumRange(Math.min(7, days)),
      range: {
        pageviews: byDay.reduce((s, x) => s + x.pageviews, 0),
        visitors: totVids.size,
        sessions: totSids.size,
      },
    },
    adViewsTotal: ads.reduce((s, a) => s + (a.views || 0), 0),
    topAds,
  };
}

// ---- Empresas (agrupador interno, admin-only) ----------------------------

export function listCompanies() {
  const counts = new Map();
  for (const a of db().ads) if (a.companyCode) counts.set(a.companyCode, (counts.get(a.companyCode) || 0) + 1);
  return db()
    .companies.slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => ({ ...c, adCount: counts.get(c.code) || 0 }));
}

export function getCompany(code) {
  return db().companies.find((c) => c.code === code) || null;
}

export function createCompany({ code, name, notes = null }) {
  if (getCompany(code)) {
    const err = new Error('Codigo de empresa ja existe');
    err.code = 'DUPLICATE';
    throw err;
  }
  const company = { code, name, notes, createdAt: nowIso() };
  db().companies.push(company);
  persist();
  return company;
}

export function updateCompany(code, patch = {}) {
  const c = getCompany(code);
  if (!c) return null;
  if ('name' in patch) c.name = patch.name;
  if ('notes' in patch) c.notes = patch.notes;
  persist();
  return c;
}

// Retorna null se nao existe; lanca HAS_ADS se houver anuncios vinculados.
export function deleteCompany(code) {
  const c = getCompany(code);
  if (!c) return null;
  if (db().ads.some((a) => a.companyCode === code) || db().sales.some((s) => s.companyCode === code)) {
    const err = new Error('Empresa possui anuncios vinculados');
    err.code = 'HAS_ADS';
    throw err;
  }
  db().companies = db().companies.filter((x) => x.code !== code);
  persist();
  return c;
}

// ---- Razao de vendas e conciliacao --------------------------------------

function reconciliationForSale(saleId) {
  const link = db().reconciliationItems.find((i) =>
    i.saleId === saleId && db().reconciliationBatches.some((b) => b.id === i.batchId && b.status !== 'cancelled')
  );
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
  if (ad.soldAt) throw httpError('Venda ja confirmada', 409);
  if (ad.status !== 'published') throw httpError('Somente anuncio publicado pode ser vendido', 409);
  const company = getCompany(ad.companyCode);
  if (!company) throw httpError('Selecione uma empresa antes de confirmar a venda', 422);
  const saleAmountCents = Number(payload.saleAmountCents);
  const adjustmentCents = Number(payload.adjustmentCents || 0);
  if (!Number.isSafeInteger(saleAmountCents) || saleAmountCents < 0) throw httpError('Valor da venda invalido', 422);
  if (!Number.isSafeInteger(adjustmentCents) || saleAmountCents + adjustmentCents < 0) throw httpError('Ajuste invalido', 422);
  const adjustmentReason = String(payload.adjustmentReason || '').trim();
  if (adjustmentCents !== 0 && !adjustmentReason) throw httpError('Justificativa do ajuste e obrigatoria', 422);
  const soldAt = nowIso();
  const sale = {
    id: newId(), adId, itemRef: ad.ref || ad.id, itemTitleSnapshot: ad.title,
    companyCode: company.code, companyNameSnapshot: company.name, currency: 'BRL',
    saleAmountCents, adjustmentCents, adjustmentReason: adjustmentReason || null,
    soldAt, createdAt: soldAt,
  };
  db().sales.push(sale);
  ad.soldAt = soldAt;
  ad.updatedAt = soldAt;
  const active = activeReservation(ad.id);
  if (active) active.status = 'confirmed';
  audit('sale.confirmed', 'sale', sale.id, { adId, saleAmountCents, adjustmentCents });
  persist();
  return saleView(sale);
}

export function hasFinancialSale(adId) {
  return db().sales.some((s) => s.adId === adId);
}

export function listSales({ company, from, to, state: stateFilter, month } = {}) {
  if (month) ({ from, to } = monthBounds(month));
  let sales = db().sales.map(saleView);
  if (company) sales = sales.filter((s) => s.companyCode === company);
  if (from) sales = sales.filter((s) => s.soldAt >= from);
  if (to) sales = sales.filter((s) => s.soldAt < to);
  if (stateFilter) sales = sales.filter((s) => s.reconciliationState === stateFilter);
  sales.sort((a, b) => b.soldAt.localeCompare(a.soldAt));
  const companyMap = new Map();
  for (const sale of sales) {
    const row = companyMap.get(sale.companyCode) || {
      companyCode: sale.companyCode, companyName: sale.companyNameSnapshot,
      itemCount: 0, saleAmountCents: 0, adjustmentCents: 0, payableAmountCents: 0,
      pendingAmountCents: 0, batchedAmountCents: 0, paidAmountCents: 0,
    };
    row.itemCount++;
    row.saleAmountCents += sale.saleAmountCents;
    row.adjustmentCents += sale.adjustmentCents;
    row.payableAmountCents += sale.payableAmountCents;
    row[`${sale.reconciliationState}AmountCents`] += sale.payableAmountCents;
    companyMap.set(sale.companyCode, row);
  }
  const sum = (key) => sales.reduce((total, row) => total + row[key], 0);
  return {
    summary: {
      itemCount: sales.length, saleAmountCents: sum('saleAmountCents'),
      adjustmentCents: sum('adjustmentCents'), payableAmountCents: sum('payableAmountCents'),
    },
    byCompany: [...companyMap.values()].sort((a, b) => a.companyCode.localeCompare(b.companyCode)),
    sales,
  };
}

export function createReconciliation({ saleIds, notes = '' } = {}) {
  const ids = [...new Set(Array.isArray(saleIds) ? saleIds : [])];
  if (!ids.length) throw httpError('Selecione ao menos uma venda', 422);
  const sales = ids.map((id) => db().sales.find((s) => s.id === id));
  if (sales.some((s) => !s)) throw httpError('Venda nao encontrada', 404);
  if (new Set(sales.map((s) => s.companyCode)).size !== 1) throw httpError('Um lote deve conter vendas de uma unica empresa', 422);
  if (sales.some((s) => reconciliationForSale(s.id).reconciliationState !== 'pending')) throw httpError('Uma das vendas ja esta em conciliacao', 409);
  const company = getCompany(sales[0].companyCode);
  const ts = nowIso();
  const batch = {
    id: newId(), companyCode: company.code, companyNameSnapshot: company.name,
    currency: 'BRL', status: 'draft', itemCount: sales.length,
    totalAmountCents: sales.reduce((t, s) => t + s.saleAmountCents + s.adjustmentCents, 0),
    pixKeySnapshot: config.pix.key, notes: String(notes || '').trim(),
    readyAt: null, paidAt: null, paymentReference: null, createdAt: ts, updatedAt: ts,
  };
  db().reconciliationBatches.push(batch);
  db().reconciliationItems.push(...sales.map((sale) => ({ batchId: batch.id, saleId: sale.id })));
  audit('reconciliation.created', 'reconciliation', batch.id, { saleIds: ids });
  persist();
  return getReconciliation(batch.id);
}

export function listReconciliations({ company, status, month } = {}) {
  let rows = db().reconciliationBatches.slice();
  if (company) rows = rows.filter((b) => b.companyCode === company);
  if (status) rows = rows.filter((b) => b.status === status);
  if (month) {
    const { from, to } = monthBounds(month);
    rows = rows.filter((b) => b.createdAt >= from && b.createdAt < to);
  }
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
    batch.paymentReference = ref;
    batch.paidAt = paidAt.toISOString();
  }
  if (status === 'cancelled' && batch.status === 'paid') throw httpError('Lote pago nao pode ser cancelado', 409);
  batch.status = status;
  batch.updatedAt = nowIso();
  if (status === 'ready') batch.readyAt = batch.updatedAt;
  if (status === 'cancelled') db().reconciliationItems = db().reconciliationItems.filter((i) => i.batchId !== id);
  audit(`reconciliation.${status}`, 'reconciliation', id, payload);
  persist();
  return getReconciliation(id);
}

// ---- Fechamentos mensais -----------------------------------------------

function buildMonthly(month) {
  const result = listSales({ month });
  return {
    referenceMonth: month, timezone: 'America/Sao_Paulo', status: 'preview',
    generatedAt: nowIso(), closedAt: null,
    overview: {
      ...result.summary, companyCount: result.byCompany.length,
      pendingAmountCents: result.byCompany.reduce((t, c) => t + c.pendingAmountCents, 0),
      batchedAmountCents: result.byCompany.reduce((t, c) => t + c.batchedAmountCents, 0),
      paidAmountCents: result.byCompany.reduce((t, c) => t + c.paidAmountCents, 0),
    },
    byCompany: result.byCompany,
    items: result.sales,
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
  Object.assign(closing, {
    status: close ? 'closed' : 'draft', generatedAt: nowIso(),
    closedAt: close ? nowIso() : null, overview: live.overview, updatedAt: nowIso(),
  });
  if (!existing) db().monthlyClosings.push(closing);
  db().monthlyClosingCompanies = db().monthlyClosingCompanies.filter((r) => r.closingId !== closing.id);
  db().monthlyClosingItems = db().monthlyClosingItems.filter((r) => r.closingId !== closing.id);
  db().monthlyClosingCompanies.push(...live.byCompany.map((r) => ({ closingId: closing.id, ...r })));
  db().monthlyClosingItems.push(...live.items.map((r) => ({ closingId: closing.id, ...r })));
  audit(close ? 'monthly_closing.closed' : 'monthly_closing.generated', 'monthly_closing', closing.id, { month });
  persist();
  return closingSnapshot(closing);
}

// ---- Rascunhos do Telegram (um por chat) ---------------------------------
// O bot acumula fotos + texto ate o anuncio estar completo (foto, titulo,
// preco, descricao); so entao vira um anuncio de verdade.

export function getTgDraft(chatId) {
  return db().tgDrafts[String(chatId)] || null;
}

export function saveTgDraft(chatId, draft) {
  const key = String(chatId);
  const current = db().tgDrafts[key] || { text: '', images: [] };
  const next = {
    text: draft.text !== undefined ? draft.text : current.text,
    images: draft.images !== undefined ? draft.images : current.images,
    updatedAt: nowIso(),
  };
  db().tgDrafts[key] = next;
  persist();
  return next;
}

export function deleteTgDraft(chatId) {
  delete db().tgDrafts[String(chatId)];
  persist();
}

// Exposto para os testes/seed.
export function _reset() {
  state = structuredClone(EMPTY);
  return persist();
}
