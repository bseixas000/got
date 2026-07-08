// Rotas do painel de administrador (protegidas por token).
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as store from '../db.js';
import { config } from '../config.js';
import { publicView } from './ads.js';
import { requireAdmin, login, logout } from '../middleware/auth.js';
import { removeImages } from '../lib/images.js';
import { parseAd } from '../ingest/parser.js';

export const router = Router();

// ---- Upload de imagens no painel (multipart) ----------------------------
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    cb(null, config.uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, crypto.randomBytes(8).toString('hex') + Date.now().toString(36) + ext);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});

// Converte anuncio completo (inclui campos internos) para o admin.
function adminView(ad) {
  return { ...publicView(ad), status: ad.status, source: ad.source, sourceMeta: ad.sourceMeta, updatedAt: ad.updatedAt };
}

// ---- Login / logout ------------------------------------------------------
router.post('/login', (req, res) => {
  const token = login(req.body?.password);
  if (!token) return res.status(401).json({ error: 'Senha incorreta' });
  res.json({ token });
});

router.post('/logout', requireAdmin, (req, res) => {
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (m) logout(m[1]);
  res.json({ ok: true });
});

// Tudo abaixo exige autenticacao.
router.use(requireAdmin);

// ---- Estatisticas e listagem --------------------------------------------
router.get('/stats', (_req, res) => res.json(store.stats()));

router.get('/ads', (req, res) => {
  const { status, search, source, sort } = req.query;
  const ads = store.listAds({ status: status || undefined, search, source, sort });
  res.json({ ads: ads.map(adminView), count: ads.length });
});

router.get('/ads/:id', (req, res) => {
  const ad = store.getAd(req.params.id);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});

// ---- Criar anuncio manual (com upload de imagens) -----------------------
router.post('/ads', upload.array('images', 12), (req, res) => {
  const b = req.body || {};
  const images = (req.files || []).map((f) => `uploads/${f.filename}`);
  const priceNum = b.price !== undefined && b.price !== '' ? Number(b.price) : null;
  const ad = store.createAd({
    title: b.title,
    price: Number.isFinite(priceNum) ? priceNum : null,
    priceText: b.priceText || (priceNum != null ? String(priceNum) : ''),
    description: b.description,
    category: b.category,
    contact: b.contact,
    images,
    source: 'manual',
    status: b.status === 'published' ? 'published' : 'backlog',
  });
  res.status(201).json(adminView(ad));
});

// ---- Editar anuncio ------------------------------------------------------
router.put('/ads/:id', (req, res) => {
  const b = req.body || {};
  const patch = {};
  for (const k of ['title', 'priceText', 'description', 'category', 'contact', 'status', 'images']) {
    if (k in b) patch[k] = b[k];
  }
  if ('price' in b) {
    const n = b.price === '' || b.price === null ? null : Number(b.price);
    patch.price = Number.isFinite(n) ? n : null;
  }
  const ad = store.updateAd(req.params.id, patch);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});

// ---- Adicionar imagens a um anuncio existente ---------------------------
router.post('/ads/:id/images', upload.array('images', 12), (req, res) => {
  const images = (req.files || []).map((f) => `uploads/${f.filename}`);
  const ad = store.addImages(req.params.id, images);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});

// ---- Remover uma imagem de um anuncio -----------------------------------
router.delete('/ads/:id/images', (req, res) => {
  const ad = store.getAd(req.params.id);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  const target = req.body?.image;
  const rel = String(target || '').replace(/^https?:\/\/[^/]+\//, '').replace(/^\//, '');
  const next = ad.images.filter((img) => img !== rel);
  removeImages(ad.images.filter((img) => img === rel));
  const updated = store.updateAd(ad.id, { images: next });
  res.json(adminView(updated));
});

// ---- Acoes de fluxo: aprovar / rejeitar / arquivar ----------------------
router.post('/ads/:id/approve', (req, res) => {
  const ad = store.updateAd(req.params.id, { status: 'published' });
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});
router.post('/ads/:id/reject', (req, res) => {
  const ad = store.updateAd(req.params.id, { status: 'rejected' });
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});
router.post('/ads/:id/archive', (req, res) => {
  const ad = store.updateAd(req.params.id, { status: 'archived' });
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});

// ---- Excluir anuncio (remove tambem as imagens do disco) ----------------
router.delete('/ads/:id', (req, res) => {
  const ad = store.getAd(req.params.id);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  removeImages(ad.images);
  store.deleteAd(req.params.id);
  res.json({ ok: true });
});

// ---- Reprocessar o texto de um anuncio pelo parser (util no backlog) ----
router.post('/ads/:id/reparse', (req, res) => {
  const ad = store.getAd(req.params.id);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  const src = req.body?.text || ad.description || ad.title;
  const parsed = parseAd(src);
  res.json({ suggestion: parsed });
});
