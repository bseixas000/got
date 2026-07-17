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
