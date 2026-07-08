// Camada de persistencia simples baseada em um unico arquivo JSON.
// Zero dependencias nativas -> instala e roda em qualquer lugar.
// Escrita atomica (grava em arquivo temporario e renomeia) para evitar corrupcao.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

const EMPTY = { ads: [], meta: { version: 1 } };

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
    state = { ...EMPTY, ...parsed, ads: Array.isArray(parsed.ads) ? parsed.ads : [] };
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

// ---- Operacoes sobre anuncios -------------------------------------------

export function listAds({ status, search, category, source, sort = 'recent' } = {}) {
  let ads = db().ads.slice();

  if (status) {
    const set = new Set(Array.isArray(status) ? status : [status]);
    ads = ads.filter((a) => set.has(a.status));
  }
  if (source) ads = ads.filter((a) => a.source === source);
  if (category) ads = ads.filter((a) => (a.category || '').toLowerCase() === category.toLowerCase());
  if (search) {
    const q = search.toLowerCase();
    ads = ads.filter(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.description || '').toLowerCase().includes(q) ||
        (a.category || '').toLowerCase().includes(q)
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

  const allowed = ['title', 'price', 'priceText', 'currency', 'description', 'category', 'contact', 'images', 'status'];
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
  const ads = db().ads;
  const idx = ads.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = ads.splice(idx, 1);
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
  };
}

export function categories() {
  const set = new Set();
  for (const a of db().ads) if (a.category && a.status === 'published') set.add(a.category);
  return [...set].sort((a, b) => a.localeCompare(b));
}

// Exposto para os testes/seed.
export function _reset() {
  state = structuredClone(EMPTY);
  return persist();
}
