// Rotas do painel de administrador (protegidas por token).
import { Router } from 'express';
import multer from 'multer';
import * as store from '../store.js';
import { publicView } from './ads.js';
import { requireAdmin, login, logout } from '../middleware/auth.js';
import { saveBuffer, removeImages } from '../lib/images.js';
import { parseAd } from '../ingest/parser.js';

export const router = Router();

// Upload em memoria: os buffers vao para o Storage/disco via saveBuffer (funciona
// em serverless, onde o disco e efemero).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});

// Sobe todos os arquivos recebidos e devolve as URLs/caminhos.
async function persistUploads(files = []) {
  return Promise.all(files.map((f) => saveBuffer(f.buffer, { mime: f.mimetype, name: f.originalname })));
}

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
router.get('/stats', async (_req, res, next) => {
  try {
    res.json(await store.stats());
  } catch (err) {
    next(err);
  }
});

router.get('/ads', async (req, res, next) => {
  try {
    const { status, search, source, sort } = req.query;
    const ads = await store.listAds({ status: status || undefined, search, source, sort });
    res.json({ ads: ads.map(adminView), count: ads.length });
  } catch (err) {
    next(err);
  }
});

router.get('/ads/:id', async (req, res, next) => {
  try {
    const ad = await store.getAd(req.params.id);
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    res.json(adminView(ad));
  } catch (err) {
    next(err);
  }
});

// ---- Criar anuncio manual (com upload de imagens) -----------------------
router.post('/ads', upload.array('images', 12), async (req, res, next) => {
  try {
    const b = req.body || {};
    const images = await persistUploads(req.files);
    const priceNum = b.price !== undefined && b.price !== '' ? Number(b.price) : null;
    const ad = await store.createAd({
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
  } catch (err) {
    next(err);
  }
});

// ---- Editar anuncio ------------------------------------------------------
router.put('/ads/:id', async (req, res, next) => {
  try {
    const b = req.body || {};
    const patch = {};
    for (const k of ['title', 'priceText', 'description', 'category', 'contact', 'status', 'images']) {
      if (k in b) patch[k] = b[k];
    }
    if ('price' in b) {
      const n = b.price === '' || b.price === null ? null : Number(b.price);
      patch.price = Number.isFinite(n) ? n : null;
    }
    const ad = await store.updateAd(req.params.id, patch);
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    res.json(adminView(ad));
  } catch (err) {
    next(err);
  }
});

// ---- Adicionar imagens a um anuncio existente ---------------------------
router.post('/ads/:id/images', upload.array('images', 12), async (req, res, next) => {
  try {
    const images = await persistUploads(req.files);
    const ad = await store.addImages(req.params.id, images);
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    res.json(adminView(ad));
  } catch (err) {
    next(err);
  }
});

// ---- Remover uma imagem de um anuncio -----------------------------------
router.delete('/ads/:id/images', async (req, res, next) => {
  try {
    const ad = await store.getAd(req.params.id);
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    const target = req.body?.image;
    // Aceita tanto a URL absoluta quanto o caminho relativo salvo no anuncio.
    const match = ad.images.find((img) => img === target || absoluteEquals(img, target));
    const next2 = ad.images.filter((img) => img !== match);
    if (match) await removeImages([match]);
    const updated = await store.updateAd(ad.id, { images: next2 });
    res.json(adminView(updated));
  } catch (err) {
    next(err);
  }
});

// Compara imagem salva (relativa ou absoluta) com o valor enviado pelo cliente.
function absoluteEquals(stored, incoming) {
  if (!stored || !incoming) return false;
  const tail = (s) => String(s).replace(/^https?:\/\/[^/]+\//, '').replace(/^\//, '');
  return tail(stored) === tail(incoming);
}

// ---- Acoes de fluxo: aprovar / rejeitar / arquivar ----------------------
async function setStatus(req, res, next, status, okMsg) {
  try {
    const ad = await store.updateAd(req.params.id, { status });
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    res.json(adminView(ad));
  } catch (err) {
    next(err);
  }
}
router.post('/ads/:id/approve', (req, res, next) => setStatus(req, res, next, 'published'));
router.post('/ads/:id/reject', (req, res, next) => setStatus(req, res, next, 'rejected'));
router.post('/ads/:id/archive', (req, res, next) => setStatus(req, res, next, 'archived'));

// ---- Excluir anuncio (remove tambem as imagens) -------------------------
router.delete('/ads/:id', async (req, res, next) => {
  try {
    const ad = await store.getAd(req.params.id);
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    await removeImages(ad.images);
    await store.deleteAd(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---- Reprocessar o texto de um anuncio pelo parser ----------------------
router.post('/ads/:id/reparse', async (req, res, next) => {
  try {
    const ad = await store.getAd(req.params.id);
    if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
    const src = req.body?.text || ad.description || ad.title;
    res.json({ suggestion: parseAd(src) });
  } catch (err) {
    next(err);
  }
});
