// Persistencia no Supabase Postgres. Mesma interface de server/db.js, porem async.
// Selecionado automaticamente por server/store.js quando SUPABASE_URL esta definido.
import { config } from './config.js';
import { supabase } from './lib/supabase.js';

const TABLE = 'ads';

// Converte a linha (snake_case do Postgres) para o formato usado pelas rotas (camelCase).
const rowToAd = (r) =>
  r && {
    id: r.id,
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
  };

// Remove caracteres que quebrariam a gramatica do filtro .or() do PostgREST.
const sanitize = (s) => String(s || '').replace(/[,()]/g, ' ').trim();

export async function listAds({ status, search, category, source, sort = 'recent' } = {}) {
  let q = supabase.from(TABLE).select('*');
  if (status) {
    q = Array.isArray(status) ? q.in('status', status) : q.eq('status', status);
  }
  if (source) q = q.eq('source', source);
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
