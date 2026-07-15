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

export async function listAds({ status, search, category, source, sort = 'recent', sold, from, to } = {}) {
  let q = supabase.from(TABLE).select('*');
  if (status) {
    q = Array.isArray(status) ? q.in('status', status) : q.eq('status', status);
  }
  if (source) q = q.eq('source', source);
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
