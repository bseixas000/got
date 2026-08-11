// Persistencia no Supabase Postgres. Mesma interface de server/db.js, porem async.
// Selecionado automaticamente por server/store.js quando SUPABASE_URL esta definido.
import { config } from './config.js';
import { supabase } from './lib/supabase.js';

const TABLE = 'ads';
const RES = 'reservations';
const DRAFTS = 'telegram_drafts';

// Converte a linha (snake_case do Postgres) para o formato usado pelas rotas (camelCase).
const rowToAd = (r) =>
  r && {
    id: r.id,
    ref: r.ref || null,
    title: r.title,
    price: r.price === null || r.price === undefined ? null : Number(r.price),
    priceText: r.price_text || '',
    currency: r.currency || config.currency,
    description: r.description || '',
    category: r.category || null,
    contact: r.contact || null,
    images: Array.isArray(r.images) ? r.images : [],
    status: r.status,
    source: r.source,
    sourceMeta: r.source_meta || null,
    soldAt: r.sold_at || null,
    views: Number(r.views) || 0,
    companyCode: r.company_code || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    publishedAt: r.published_at,
  };

const rowToReservation = (r) =>
  r && {
    id: r.id,
    adId: r.ad_id,
    buyerName: r.buyer_name || '',
    buyerEmail: r.buyer_email || '',
    cpfMasked: r.cpf_masked || null,
    status: r.status,
    pixTxid: r.pix_txid || null,
    amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };

// Remove caracteres que quebrariam a gramatica do filtro .or() do PostgREST.
const sanitize = (s) => String(s || '').replace(/[,()]/g, ' ').trim();

// ---- Anuncios -----------------------------------------------------------

export async function listAds({ status, search, category, source, sort = 'recent', sold, from, to, company } = {}) {
  let q = supabase.from(TABLE).select('*');
  if (status) {
    q = Array.isArray(status) ? q.in('status', status) : q.eq('status', status);
  }
  if (source) q = q.eq('source', source);
  if (company) q = q.eq('company_code', company);
  if (category) q = q.ilike('category', category);
  if (sold === true) q = q.not('sold_at', 'is', null);
  else if (sold === false) q = q.is('sold_at', null);
  if (from) q = q.gte('created_at', from);
  if (to) q = q.lte('created_at', to);
  if (search) {
    const s = sanitize(search);
    if (s) q = q.or(`title.ilike.%${s}%,description.ilike.%${s}%,category.ilike.%${s}%,ref.ilike.%${s}%`);
  }
  switch (sort) {
    case 'price_asc':
      q = q.order('price', { ascending: true, nullsFirst: false });
      break;
    case 'price_desc':
      q = q.order('price', { ascending: false, nullsFirst: false });
      break;
    case 'oldest':
      q = q.order('created_at', { ascending: true });
      break;
    case 'views':
      q = q.order('views', { ascending: false });
      break;
    default:
      q = q.order('created_at', { ascending: false });
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data || []).map(rowToAd);
}

export async function getAd(id) {
  const { data, error } = await supabase.from(TABLE).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return rowToAd(data);
}

export async function createAd(data = {}) {
  const row = {
    title: data.title?.trim() || 'Anuncio sem titulo',
    price: typeof data.price === 'number' && !Number.isNaN(data.price) ? data.price : null,
    price_text: data.priceText || (typeof data.price === 'number' ? String(data.price) : ''),
    currency: data.currency || config.currency,
    description: data.description?.trim() || '',
    category: data.category?.trim() || null,
    contact: data.contact?.trim() || null,
    images: Array.isArray(data.images) ? data.images.filter(Boolean) : [],
    status: data.status || 'backlog',
    source: data.source || 'manual',
    source_meta: data.sourceMeta || null,
    sold_at: data.soldAt || null,
    company_code: data.companyCode || null,
    published_at: data.status === 'published' ? new Date().toISOString() : null,
  };
  // ref e gerado por sequence no banco; so enviamos se explicitamente fornecido (migracao).
  if (data.ref) row.ref = data.ref;
  const { data: created, error } = await supabase.from(TABLE).insert(row).select().single();
  if (error) throw new Error(error.message);
  return rowToAd(created);
}

export async function updateAd(id, patch = {}) {
  const current = await getAd(id);
  if (!current) return null;

  const map = {
    title: 'title',
    price: 'price',
    priceText: 'price_text',
    currency: 'currency',
    description: 'description',
    category: 'category',
    contact: 'contact',
    images: 'images',
    status: 'status',
    soldAt: 'sold_at',
    companyCode: 'company_code',
  };
  const row = {};
  for (const [k, col] of Object.entries(map)) if (k in patch) row[col] = patch[k];
  if (patch.status === 'published' && !current.publishedAt) row.published_at = new Date().toISOString();

  const { data, error } = await supabase.from(TABLE).update(row).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return rowToAd(data);
}

export async function deleteAd(id) {
  const { data, error } = await supabase.from(TABLE).delete().eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.message);
  return rowToAd(data);
}

export async function addImages(id, relPaths = []) {
  const ad = await getAd(id);
  if (!ad) return null;
  const images = [...ad.images, ...relPaths.filter(Boolean)];
  return updateAd(id, { images });
}

export async function stats() {
  const { data, error } = await supabase.from(TABLE).select('status, sold_at');
  if (error) throw new Error(error.message);
  const by = (s) => data.filter((r) => r.status === s).length;
  return {
    total: data.length,
    backlog: by('backlog'),
    published: by('published'),
    rejected: by('rejected'),
    archived: by('archived'),
    sold: data.filter((r) => r.sold_at).length,
  };
}

export async function categories() {
  const { data, error } = await supabase
    .from(TABLE)
    .select('category')
    .eq('status', 'published')
    .not('category', 'is', null);
  if (error) throw new Error(error.message);
  return [...new Set(data.map((r) => r.category))].sort((a, b) => a.localeCompare(b));
}

// ---- Reservas -----------------------------------------------------------

export async function createReservation(data = {}) {
  const row = {
    ad_id: data.adId,
    buyer_name: data.buyerName || '',
    buyer_email: data.buyerEmail || '',
    cpf_masked: data.cpfMasked || null,
    status: data.status || 'active',
    pix_txid: data.pixTxid || null,
    amount: typeof data.amount === 'number' ? data.amount : null,
    expires_at: data.expiresAt,
  };
  const { data: created, error } = await supabase.from(RES).insert(row).select().single();
  if (error) {
    // Violacao do indice unico parcial (uma reserva ativa por anuncio).
    if (error.code === '23505') {
      const e = new Error('Anuncio ja reservado');
      e.code = 'RESERVED';
      throw e;
    }
    throw new Error(error.message);
  }
  return rowToReservation(created);
}

export async function getReservation(id) {
  const { data, error } = await supabase.from(RES).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return rowToReservation(data);
}

export async function listReservations({ adId, status } = {}) {
  let q = supabase.from(RES).select('*');
  if (adId) q = q.eq('ad_id', adId);
  if (status) q = q.eq('status', status);
  q = q.order('created_at', { ascending: false });
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data || []).map(rowToReservation);
}

export async function updateReservation(id, patch = {}) {
  const row = {};
  if ('status' in patch) row.status = patch.status;
  const { data, error } = await supabase.from(RES).update(row).eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.message);
  return rowToReservation(data);
}

export async function activeReservation(adId) {
  const { data, error } = await supabase
    .from(RES)
    .select('*')
    .eq('ad_id', adId)
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return rowToReservation(data);
}

export async function releaseExpiredReservations() {
  const { data, error } = await supabase
    .from(RES)
    .update({ status: 'expired' })
    .eq('status', 'active')
    .lte('expires_at', new Date().toISOString())
    .select('id');
  if (error) throw new Error(error.message);
  return (data || []).length;
}

// ---- Analytics ------------------------------------------------------------

const EVENTS = 'analytics_events';

// Incrementa o contador de visualizacoes de forma atomica (funcao SQL da
// migracao 09). Se a funcao nao existir, cai num read-modify-write simples.
export async function incrementAdViews(id) {
  const { error } = await supabase.rpc('increment_ad_views', { p_ad_id: id });
  if (!error) return true;
  const ad = await getAd(id);
  if (!ad) return null;
  await supabase.from(TABLE).update({ views: (ad.views || 0) + 1 }).eq('id', id);
  return true;
}

export async function trackEvent({ type = 'pv', path = '', vid = '', sid = '', adId = null } = {}) {
  const { error } = await supabase.from(EVENTS).insert({
    type: String(type).slice(0, 10),
    path: String(path).slice(0, 200),
    vid: String(vid).slice(0, 40),
    sid: String(sid).slice(0, 40),
    ad_id: adId || null,
  });
  if (error) throw new Error(error.message);
}

// Serie diaria de visualizacoes de UM anuncio (eventos type='ad').
export async function adViewsSeries(adId, days = 30) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
  const cutoff = cutoffDate.toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from(EVENTS)
    .select('day')
    .eq('type', 'ad')
    .eq('ad_id', adId)
    .gte('day', cutoff)
    .limit(100000);
  if (error) throw new Error(error.message);

  const counts = new Map();
  for (const e of data || []) {
    const day = String(e.day);
    counts.set(day, (counts.get(day) || 0) + 1);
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

export async function analyticsSummary(days = 30) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
  const cutoff = cutoffDate.toISOString().slice(0, 10);

  // Somente pageviews do catalogo ('pv') — eventos 'ad' tem serie propria.
  const { data: events, error } = await supabase
    .from(EVENTS)
    .select('day, vid, sid')
    .eq('type', 'pv')
    .gte('day', cutoff)
    .limit(100000);
  if (error) throw new Error(error.message);

  const byDayMap = new Map();
  const totVids = new Set();
  const totSids = new Set();
  for (const e of events || []) {
    const day = String(e.day);
    let d = byDayMap.get(day);
    if (!d) byDayMap.set(day, (d = { pageviews: 0, vids: new Set(), sids: new Set() }));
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
    const daysSet = new Set(byDay.slice(-n).map((x) => x.day));
    const ev = (events || []).filter((e) => daysSet.has(String(e.day)));
    return {
      pageviews: ev.length,
      visitors: new Set(ev.map((e) => e.vid).filter(Boolean)).size,
      sessions: new Set(ev.map((e) => e.sid).filter(Boolean)).size,
    };
  };

  const { data: top, error: topErr } = await supabase
    .from(TABLE)
    .select('id, ref, title, views, status, sold_at')
    .gt('views', 0)
    .order('views', { ascending: false })
    .limit(10);
  if (topErr) throw new Error(topErr.message);

  const { data: allViews, error: sumErr } = await supabase.from(TABLE).select('views');
  if (sumErr) throw new Error(sumErr.message);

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
    adViewsTotal: (allViews || []).reduce((s, r) => s + (Number(r.views) || 0), 0),
    topAds: (top || []).map((a) => ({
      id: a.id,
      ref: a.ref,
      title: a.title,
      views: Number(a.views) || 0,
      status: a.status,
      soldAt: a.sold_at,
    })),
  };
}

// ---- Empresas (agrupador interno, admin-only) ----------------------------

const COMPANIES = 'companies';

const rowToCompany = (r) =>
  r && { code: r.code, name: r.name, notes: r.notes || null, createdAt: r.created_at };

export async function listCompanies() {
  const [{ data: comps, error: e1 }, { data: adRows, error: e2 }] = await Promise.all([
    supabase.from(COMPANIES).select('*').order('code'),
    supabase.from(TABLE).select('company_code').not('company_code', 'is', null),
  ]);
  if (e1) throw new Error(e1.message);
  if (e2) throw new Error(e2.message);
  const counts = new Map();
  for (const r of adRows || []) counts.set(r.company_code, (counts.get(r.company_code) || 0) + 1);
  return (comps || []).map((r) => ({ ...rowToCompany(r), adCount: counts.get(r.code) || 0 }));
}

export async function getCompany(code) {
  const { data, error } = await supabase.from(COMPANIES).select('*').eq('code', code).maybeSingle();
  if (error) throw new Error(error.message);
  return rowToCompany(data);
}

export async function createCompany({ code, name, notes = null }) {
  const { data, error } = await supabase
    .from(COMPANIES)
    .insert({ code, name, notes })
    .select()
    .single();
  if (error) {
    if (error.code === '23505') {
      const e = new Error('Codigo de empresa ja existe');
      e.code = 'DUPLICATE';
      throw e;
    }
    throw new Error(error.message);
  }
  return rowToCompany(data);
}

export async function updateCompany(code, patch = {}) {
  const row = {};
  if ('name' in patch) row.name = patch.name;
  if ('notes' in patch) row.notes = patch.notes;
  const { data, error } = await supabase.from(COMPANIES).update(row).eq('code', code).select().maybeSingle();
  if (error) throw new Error(error.message);
  return rowToCompany(data);
}

export async function deleteCompany(code) {
  const company = await getCompany(code);
  if (!company) return null;
  const { count, error: cntErr } = await supabase
    .from(TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('company_code', code);
  if (cntErr) throw new Error(cntErr.message);
  if ((count || 0) > 0) {
    const e = new Error('Empresa possui anuncios vinculados');
    e.code = 'HAS_ADS';
    throw e;
  }
  const { error } = await supabase.from(COMPANIES).delete().eq('code', code);
  if (error) throw new Error(error.message);
  return company;
}

// ---- Razao de vendas e conciliacao --------------------------------------

const rowToSale = (r) => r && ({
  id: r.id, adId: r.ad_id, itemRef: r.item_ref,
  itemTitleSnapshot: r.item_title_snapshot, companyCode: r.company_code,
  companyNameSnapshot: r.company_name_snapshot, currency: r.currency || 'BRL',
  saleAmountCents: Number(r.sale_amount_cents), adjustmentCents: Number(r.adjustment_cents || 0),
  payableAmountCents: Number(r.payable_amount_cents), adjustmentReason: r.adjustment_reason || null,
  soldAt: r.sold_at, createdAt: r.created_at,
});

const rowToBatch = (r) => r && ({
  id: r.id, companyCode: r.company_code, companyNameSnapshot: r.company_name_snapshot,
  currency: r.currency || 'BRL', status: r.status, itemCount: Number(r.item_count || 0),
  totalAmountCents: Number(r.total_amount_cents || 0), pixKeySnapshot: r.pix_key_snapshot,
  notes: r.notes || '', readyAt: r.ready_at, paidAt: r.paid_at,
  paymentReference: r.payment_reference, createdAt: r.created_at, updatedAt: r.updated_at,
});

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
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

export async function confirmSale(adId, payload = {}) {
  const amount = Number(payload.saleAmountCents);
  const adjustment = Number(payload.adjustmentCents || 0);
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(adjustment)) throw httpError('Valor da venda invalido', 422);
  const { data, error } = await supabase.rpc('confirm_ad_sale', {
    p_ad_id: adId, p_sale_amount_cents: amount, p_adjustment_cents: adjustment,
    p_adjustment_reason: String(payload.adjustmentReason || '').trim() || null,
  });
  if (error) throw httpError(error.message, /empresa|valor|ajuste/i.test(error.message) ? 422 : 409);
  return rowToSale(Array.isArray(data) ? data[0] : data);
}

export async function hasFinancialSale(adId) {
  const { count, error } = await supabase.from('sales').select('id', { count: 'exact', head: true }).eq('ad_id', adId);
  if (error) throw new Error(error.message);
  return (count || 0) > 0;
}

async function salesWithState({ company, from, to, month } = {}) {
  if (month) ({ from, to } = monthBounds(month));
  let q = supabase.from('sales').select('*').order('sold_at', { ascending: false });
  if (company) q = q.eq('company_code', company);
  if (from) q = q.gte('sold_at', from);
  if (to) q = q.lt('sold_at', to);
  const [{ data: rows, error }, { data: links, error: linkError }, { data: batches, error: batchError }] = await Promise.all([
    q,
    supabase.from('reconciliation_items').select('*'),
    supabase.from('reconciliation_batches').select('id,status'),
  ]);
  if (error || linkError || batchError) throw new Error((error || linkError || batchError).message);
  const batchMap = new Map((batches || []).map((b) => [b.id, b]));
  const linkMap = new Map((links || []).filter((l) => batchMap.get(l.batch_id)?.status !== 'cancelled').map((l) => [l.sale_id, l.batch_id]));
  return (rows || []).map(rowToSale).map((sale) => {
    const batchId = linkMap.get(sale.id) || null;
    const batch = batchMap.get(batchId);
    return { ...sale, reconciliationState: !batch ? 'pending' : batch.status === 'paid' ? 'paid' : 'batched', reconciliationBatchId: batchId };
  });
}

function summarizeSales(sales) {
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
  const sum = (key) => sales.reduce((t, s) => t + s[key], 0);
  return {
    summary: { itemCount: sales.length, saleAmountCents: sum('saleAmountCents'), adjustmentCents: sum('adjustmentCents'), payableAmountCents: sum('payableAmountCents') },
    byCompany: [...companyMap.values()].sort((a, b) => a.companyCode.localeCompare(b.companyCode)), sales,
  };
}

export async function listSales(filters = {}) {
  let sales = await salesWithState(filters);
  if (filters.state) sales = sales.filter((s) => s.reconciliationState === filters.state);
  return summarizeSales(sales);
}

export async function createReconciliation({ saleIds, notes = '' } = {}) {
  const ids = [...new Set(Array.isArray(saleIds) ? saleIds : [])];
  if (!ids.length) throw httpError('Selecione ao menos uma venda', 422);
  const { data, error } = await supabase.rpc('create_reconciliation_batch', {
    p_sale_ids: ids, p_notes: String(notes || '').trim(), p_pix_key: config.pix.key,
  });
  if (error) throw httpError(error.message, /unica|conciliacao|venda/i.test(error.message) ? 409 : 400);
  const id = Array.isArray(data) ? data[0]?.id || data[0] : data?.id || data;
  return getReconciliation(id);
}

export async function listReconciliations({ company, status, month } = {}) {
  let q = supabase.from('reconciliation_batches').select('*').order('created_at', { ascending: false });
  if (company) q = q.eq('company_code', company);
  if (status) q = q.eq('status', status);
  if (month) {
    const { from, to } = monthBounds(month);
    q = q.gte('created_at', from).lt('created_at', to);
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return Promise.all((data || []).map((b) => getReconciliation(b.id)));
}

export async function getReconciliation(id) {
  const [{ data: batch, error }, { data: links, error: linkError }] = await Promise.all([
    supabase.from('reconciliation_batches').select('*').eq('id', id).maybeSingle(),
    supabase.from('reconciliation_items').select('sale_id').eq('batch_id', id),
  ]);
  if (error || linkError) throw new Error((error || linkError).message);
  if (!batch) return null;
  const ids = (links || []).map((l) => l.sale_id);
  let sales = [];
  if (ids.length) {
    const result = await supabase.from('sales').select('*').in('id', ids);
    if (result.error) throw new Error(result.error.message);
    sales = (result.data || []).map(rowToSale);
  }
  return { ...rowToBatch(batch), sales };
}

export async function updateReconciliationStatus(id, status, payload = {}) {
  const current = await getReconciliation(id);
  if (!current) throw httpError('Lote nao encontrado', 404);
  const patch = { status };
  if (status === 'ready') {
    if (current.status !== 'draft') throw httpError('Somente lote em rascunho pode ficar pronto', 409);
    patch.ready_at = new Date().toISOString();
  } else if (status === 'paid') {
    if (current.status !== 'ready') throw httpError('Somente lote pronto pode ser pago', 409);
    const ref = String(payload.paymentReference || '').trim();
    if (!ref) throw httpError('Referencia do pagamento e obrigatoria', 422);
    patch.payment_reference = ref;
    patch.paid_at = payload.paidAt ? new Date(payload.paidAt).toISOString() : new Date().toISOString();
  } else if (status === 'cancelled' && current.status === 'paid') {
    throw httpError('Lote pago nao pode ser cancelado', 409);
  }
  const { error } = await supabase.from('reconciliation_batches').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
  if (status === 'cancelled') {
    const unlink = await supabase.from('reconciliation_items').delete().eq('batch_id', id);
    if (unlink.error) throw new Error(unlink.error.message);
  }
  return getReconciliation(id);
}

function monthlyFromSales(month, sales) {
  const result = summarizeSales(sales);
  return {
    referenceMonth: month, timezone: 'America/Sao_Paulo', status: 'preview',
    generatedAt: new Date().toISOString(), closedAt: null,
    overview: {
      ...result.summary, companyCount: result.byCompany.length,
      pendingAmountCents: result.byCompany.reduce((t, c) => t + c.pendingAmountCents, 0),
      batchedAmountCents: result.byCompany.reduce((t, c) => t + c.batchedAmountCents, 0),
      paidAmountCents: result.byCompany.reduce((t, c) => t + c.paidAmountCents, 0),
    },
    byCompany: result.byCompany, items: result.sales,
  };
}

async function readClosing(row) {
  const [{ data: companies, error: companyError }, { data: items, error: itemError }] = await Promise.all([
    supabase.from('monthly_closing_companies').select('*').eq('closing_id', row.id).order('company_code'),
    supabase.from('monthly_closing_items').select('*').eq('closing_id', row.id).order('sold_at', { ascending: false }),
  ]);
  if (companyError || itemError) throw new Error((companyError || itemError).message);
  const mapCompany = (c) => ({
    companyCode: c.company_code, companyName: c.company_name_snapshot,
    itemCount: c.item_count, saleAmountCents: Number(c.sale_amount_cents),
    adjustmentCents: Number(c.adjustment_cents), payableAmountCents: Number(c.payable_amount_cents),
    pendingAmountCents: Number(c.pending_amount_cents), batchedAmountCents: Number(c.batched_amount_cents),
    paidAmountCents: Number(c.paid_amount_cents),
  });
  const mapItem = (i) => ({
    id: i.sale_id, companyCode: i.company_code, companyNameSnapshot: i.company_name_snapshot,
    itemRef: i.item_ref, itemTitleSnapshot: i.item_title_snapshot, soldAt: i.sold_at,
    saleAmountCents: Number(i.sale_amount_cents), adjustmentCents: Number(i.adjustment_cents),
    payableAmountCents: Number(i.payable_amount_cents), reconciliationState: i.reconciliation_state,
    reconciliationBatchId: i.reconciliation_batch_id,
  });
  return {
    id: row.id, referenceMonth: String(row.reference_month).slice(0, 7), timezone: row.timezone,
    status: row.status, generatedAt: row.generated_at, closedAt: row.closed_at,
    overview: {
      companyCount: row.company_count, itemCount: row.item_count,
      saleAmountCents: Number(row.sale_amount_cents), adjustmentCents: Number(row.adjustment_cents),
      payableAmountCents: Number(row.payable_amount_cents), pendingAmountCents: Number(row.pending_amount_cents),
      batchedAmountCents: Number(row.batched_amount_cents), paidAmountCents: Number(row.paid_amount_cents),
    },
    byCompany: (companies || []).map(mapCompany), items: (items || []).map(mapItem),
  };
}

export async function getMonthlyReport(month) {
  monthBounds(month);
  const { data: closing, error } = await supabase
    .from('monthly_closings').select('*').eq('reference_month', `${month}-01`).maybeSingle();
  if (error) throw new Error(error.message);
  if (closing?.status === 'closed') return readClosing(closing);
  return monthlyFromSales(month, await salesWithState({ month }));
}

export async function generateMonthlyReport(month, { close = false } = {}) {
  monthBounds(month);
  const live = monthlyFromSales(month, await salesWithState({ month }));
  const { data, error } = await supabase.rpc('save_monthly_closing', {
    p_reference_month: `${month}-01`, p_close: Boolean(close), p_overview: live.overview,
    p_companies: live.byCompany, p_items: live.items,
  });
  if (error) throw httpError(error.message, /encerrado/i.test(error.message) ? 409 : 400);
  const id = Array.isArray(data) ? data[0]?.id || data[0] : data?.id || data;
  const { data: closing, error: readError } = await supabase.from('monthly_closings').select('*').eq('id', id).single();
  if (readError) throw new Error(readError.message);
  return readClosing(closing);
}

// ---- Rascunhos do Telegram (um por chat) ---------------------------------

export async function getTgDraft(chatId) {
  const { data, error } = await supabase
    .from(DRAFTS)
    .select('*')
    .eq('chat_id', String(chatId))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { text: data.text || '', images: Array.isArray(data.images) ? data.images : [], updatedAt: data.updated_at } : null;
}

export async function saveTgDraft(chatId, draft) {
  const current = (await getTgDraft(chatId)) || { text: '', images: [] };
  const next = {
    chat_id: String(chatId),
    text: draft.text !== undefined ? draft.text : current.text,
    images: draft.images !== undefined ? draft.images : current.images,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from(DRAFTS)
    .upsert(next, { onConflict: 'chat_id' })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return { text: data.text || '', images: Array.isArray(data.images) ? data.images : [], updatedAt: data.updated_at };
}

export async function deleteTgDraft(chatId) {
  const { error } = await supabase.from(DRAFTS).delete().eq('chat_id', String(chatId));
  if (error) throw new Error(error.message);
}
