// Persistencia no Supabase Postgres. Mesma interface de server/db.js, porem async.
// Selecionado automaticamente por server/store.js quando SUPABASE_URL esta definido.
import { config } from './config.js';
import { supabase } from './lib/supabase.js';

const TABLE = 'ads';

// Converte a linha (snake_case do Postgres) para o formato usado pelas rotas (camelCase).
const rowToAd = (r) =>
  r && {
    id: r.id,
    ref: r.ref,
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
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    publishedAt: r.published_at,
    companyCode: r.company_code || null,
    soldAt: r.sold_at || null,
  };

// Remove caracteres que quebrariam a gramatica do filtro .or() do PostgREST.
const sanitize = (s) => String(s || '').replace(/[,()]/g, ' ').trim();

export async function listAds({ status, search, category, source, company, sort = 'recent' } = {}) {
  let q = supabase.from(TABLE).select('*');
  if (status) {
    q = Array.isArray(status) ? q.in('status', status) : q.eq('status', status);
  }
  if (source) q = q.eq('source', source);
  if (company) q = q.eq('company_code', company);
  if (category) q = q.ilike('category', category);
  if (search) {
    const s = sanitize(search);
    if (s) q = q.or(`title.ilike.%${s}%,description.ilike.%${s}%,category.ilike.%${s}%`);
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
    company_code: data.companyCode || null,
    published_at: data.status === 'published' ? new Date().toISOString() : null,
  };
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
  const { data, error } = await supabase.from(TABLE).select('status');
  if (error) throw new Error(error.message);
  const by = (s) => data.filter((r) => r.status === s).length;
  return {
    total: data.length,
    backlog: by('backlog'),
    published: by('published'),
    rejected: by('rejected'),
    archived: by('archived'),
    sold: by('sold'),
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

const rowToCompany = (r) => r && ({
  code: r.code,
  name: r.name,
  notes: r.notes || '',
  createdAt: r.created_at,
});

const rowToSale = (r) => r && ({
  id: r.id,
  adId: r.ad_id,
  itemRef: r.item_ref,
  itemTitleSnapshot: r.item_title_snapshot,
  companyCode: r.company_code,
  companyNameSnapshot: r.company_name_snapshot,
  currency: r.currency || 'BRL',
  saleAmountCents: Number(r.sale_amount_cents),
  adjustmentCents: Number(r.adjustment_cents || 0),
  payableAmountCents: Number(r.payable_amount_cents),
  adjustmentReason: r.adjustment_reason || null,
  soldAt: r.sold_at,
  createdAt: r.created_at,
});

const rowToBatch = (r) => r && ({
  id: r.id,
  companyCode: r.company_code,
  companyNameSnapshot: r.company_name_snapshot,
  currency: r.currency || 'BRL',
  status: r.status,
  itemCount: Number(r.item_count || 0),
  totalAmountCents: Number(r.total_amount_cents || 0),
  pixKeySnapshot: r.pix_key_snapshot,
  notes: r.notes || '',
  readyAt: r.ready_at,
  paidAt: r.paid_at,
  paymentReference: r.payment_reference,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function monthBounds(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) throw httpError('Mes invalido. Use YYYY-MM', 422);
  const [year, mon] = month.split('-').map(Number);
  const ny = mon === 12 ? year + 1 : year;
  const nm = mon === 12 ? 1 : mon + 1;
  return {
    from: new Date(`${month}-01T00:00:00-03:00`).toISOString(),
    to: new Date(`${ny}-${String(nm).padStart(2, '0')}-01T00:00:00-03:00`).toISOString(),
  };
}

export async function listCompanies() {
  const [{ data, error }, { data: ads, error: adsError }] = await Promise.all([
    supabase.from('companies').select('*').order('code'),
    supabase.from(TABLE).select('company_code'),
  ]);
  if (error || adsError) throw new Error((error || adsError).message);
  return (data || []).map(rowToCompany).map((c) => ({ ...c, adCount: (ads || []).filter((a) => a.company_code === c.code).length }));
}

export async function createCompany(input = {}) {
  const code = String(input.code || '').trim();
  const name = String(input.name || '').trim();
  if (!/^\d{3}$/.test(code)) throw httpError('Codigo deve ter 3 digitos', 422);
  if (!name) throw httpError('Nome da empresa e obrigatorio', 422);
  const { data, error } = await supabase.from('companies').insert({ code, name, notes: String(input.notes || '').trim() }).select().single();
  if (error) throw httpError(error.code === '23505' ? 'Codigo de empresa ja existe' : error.message, error.code === '23505' ? 409 : 400);
  return rowToCompany(data);
}

export async function updateCompany(code, patch = {}) {
  const row = {};
  if ('name' in patch) {
    row.name = String(patch.name || '').trim();
    if (!row.name) throw httpError('Nome da empresa e obrigatorio', 422);
  }
  if ('notes' in patch) row.notes = String(patch.notes || '').trim();
  const { data, error } = await supabase.from('companies').update(row).eq('code', code).select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw httpError('Empresa nao encontrada', 404);
  return rowToCompany(data);
}

export async function deleteCompany(code) {
  const { error } = await supabase.from('companies').delete().eq('code', code);
  if (error) throw httpError(error.code === '23503' ? 'Empresa possui itens vinculados' : error.message, error.code === '23503' ? 409 : 400);
  return true;
}

export async function confirmSale(adId, payload = {}) {
  const amount = Number(payload.saleAmountCents);
  const adjustment = Number(payload.adjustmentCents || 0);
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(adjustment)) throw httpError('Valor da venda invalido', 422);
  const { data, error } = await supabase.rpc('confirm_ad_sale', {
    p_ad_id: adId,
    p_sale_amount_cents: amount,
    p_adjustment_cents: adjustment,
    p_adjustment_reason: String(payload.adjustmentReason || '').trim() || null,
  });
  if (error) throw httpError(error.message, /empresa|valor|ajuste/i.test(error.message) ? 422 : 409);
  return rowToSale(Array.isArray(data) ? data[0] : data);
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
    const row = companyMap.get(sale.companyCode) || { companyCode: sale.companyCode, companyName: sale.companyNameSnapshot, itemCount: 0, saleAmountCents: 0, adjustmentCents: 0, payableAmountCents: 0, pendingAmountCents: 0, batchedAmountCents: 0, paidAmountCents: 0 };
    row.itemCount++; row.saleAmountCents += sale.saleAmountCents; row.adjustmentCents += sale.adjustmentCents; row.payableAmountCents += sale.payableAmountCents; row[`${sale.reconciliationState}AmountCents`] += sale.payableAmountCents;
    companyMap.set(sale.companyCode, row);
  }
  const sum = (key) => sales.reduce((t, s) => t + s[key], 0);
  return { summary: { itemCount: sales.length, saleAmountCents: sum('saleAmountCents'), adjustmentCents: sum('adjustmentCents'), payableAmountCents: sum('payableAmountCents') }, byCompany: [...companyMap.values()].sort((a, b) => a.companyCode.localeCompare(b.companyCode)), sales };
}

export async function listSales(filters = {}) {
  let sales = await salesWithState(filters);
  if (filters.state) sales = sales.filter((s) => s.reconciliationState === filters.state);
  return summarizeSales(sales);
}

export async function createReconciliation({ saleIds, notes = '' } = {}) {
  const ids = [...new Set(Array.isArray(saleIds) ? saleIds : [])];
  if (!ids.length) throw httpError('Selecione ao menos uma venda', 422);
  const { data, error } = await supabase.rpc('create_reconciliation_batch', { p_sale_ids: ids, p_notes: String(notes || '').trim(), p_pix_key: config.pix.key });
  if (error) throw httpError(error.message, /unica|conciliacao|venda/i.test(error.message) ? 409 : 400);
  return getReconciliation(Array.isArray(data) ? data[0]?.id || data[0] : data?.id || data);
}

export async function listReconciliations({ company, status, month } = {}) {
  let q = supabase.from('reconciliation_batches').select('*').order('created_at', { ascending: false });
  if (company) q = q.eq('company_code', company);
  if (status) q = q.eq('status', status);
  if (month) { const { from, to } = monthBounds(month); q = q.gte('created_at', from).lt('created_at', to); }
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
  } else if (status === 'cancelled' && current.status === 'paid') throw httpError('Lote pago nao pode ser cancelado', 409);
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
    referenceMonth: month, timezone: 'America/Sao_Paulo', status: 'preview', generatedAt: new Date().toISOString(), closedAt: null,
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
  const mapCompany = (c) => ({ companyCode: c.company_code, companyName: c.company_name_snapshot, itemCount: c.item_count, saleAmountCents: Number(c.sale_amount_cents), adjustmentCents: Number(c.adjustment_cents), payableAmountCents: Number(c.payable_amount_cents), pendingAmountCents: Number(c.pending_amount_cents), batchedAmountCents: Number(c.batched_amount_cents), paidAmountCents: Number(c.paid_amount_cents) });
  const mapItem = (i) => ({ id: i.sale_id, companyCode: i.company_code, companyNameSnapshot: i.company_name_snapshot, itemRef: i.item_ref, itemTitleSnapshot: i.item_title_snapshot, soldAt: i.sold_at, saleAmountCents: Number(i.sale_amount_cents), adjustmentCents: Number(i.adjustment_cents), payableAmountCents: Number(i.payable_amount_cents), reconciliationState: i.reconciliation_state, reconciliationBatchId: i.reconciliation_batch_id });
  return {
    id: row.id, referenceMonth: String(row.reference_month).slice(0, 7), timezone: row.timezone, status: row.status, generatedAt: row.generated_at, closedAt: row.closed_at,
    overview: { companyCount: row.company_count, itemCount: row.item_count, saleAmountCents: Number(row.sale_amount_cents), adjustmentCents: Number(row.adjustment_cents), payableAmountCents: Number(row.payable_amount_cents), pendingAmountCents: Number(row.pending_amount_cents), batchedAmountCents: Number(row.batched_amount_cents), paidAmountCents: Number(row.paid_amount_cents) },
    byCompany: (companies || []).map(mapCompany), items: (items || []).map(mapItem),
  };
}

export async function getMonthlyReport(month) {
  monthBounds(month);
  const { data: closing, error } = await supabase.from('monthly_closings').select('*').eq('reference_month', `${month}-01`).maybeSingle();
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
