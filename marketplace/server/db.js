// Camada de persistencia simples baseada em um unico arquivo JSON.
// Zero dependencias nativas -> instala e roda em qualquer lugar.
// Escrita atomica (grava em arquivo temporario e renomeia) para evitar corrupcao.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

const EMPTY = { ads: [], reservations: [], tgDrafts: {}, meta: { version: 2, refSeq: 0 } };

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
      meta: { ...EMPTY.meta, ...(parsed.meta || {}) },
    };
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

// Gera o proximo codigo sequencial do anuncio: NNB-000001, NNB-000002, ...
function nextRef() {
  const d = db();
  d.meta.refSeq = (d.meta.refSeq || 0) + 1;
  return 'NNB-' + String(d.meta.refSeq).padStart(6, '0');
}

// ---- Operacoes sobre anuncios -------------------------------------------

export function listAds({ status, search, category, source, sort = 'recent', sold, from, to } = {}) {
  let ads = db().ads.slice();

  if (status) {
    const set = new Set(Array.isArray(status) ? status : [status]);
    ads = ads.filter((a) => set.has(a.status));
  }
  if (source) ads = ads.filter((a) => a.source === source);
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

  const allowed = ['title', 'price', 'priceText', 'currency', 'description', 'category', 'contact', 'images', 'status', 'soldAt'];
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
