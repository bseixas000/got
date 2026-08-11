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
  return {
    ...publicView(ad),
    ref: ad.ref,
    companyCode: ad.companyCode || null,
    soldAt: ad.soldAt || null,
    status: ad.status,
    source: ad.source,
    sourceMeta: ad.sourceMeta,
    updatedAt: ad.updatedAt,
  };
}

const money = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cents || 0) / 100);
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
const sendCsv = (res, filename, rows) => {
  const body = '\ufeff' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
};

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
    const { status, search, source, company, sort } = req.query;
    const ads = await store.listAds({ status: status || undefined, search, source, company, sort });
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
      companyCode: b.companyCode || null,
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
    for (const k of ['title', 'priceText', 'description', 'category', 'contact', 'status', 'images', 'companyCode']) {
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

// ---- Empresas -----------------------------------------------------------
router.get('/companies', async (_req, res, next) => {
  try { res.json({ companies: await store.listCompanies() }); } catch (err) { next(err); }
});

router.post('/companies', async (req, res, next) => {
  try { res.status(201).json(await store.createCompany(req.body)); } catch (err) { next(err); }
});

router.put('/companies/:code', async (req, res, next) => {
  try { res.json(await store.updateCompany(req.params.code, req.body)); } catch (err) { next(err); }
});

router.delete('/companies/:code', async (req, res, next) => {
  try { await store.deleteCompany(req.params.code); res.json({ ok: true }); } catch (err) { next(err); }
});

// ---- Razao de vendas ----------------------------------------------------
router.post('/ads/:id/sell', async (req, res, next) => {
  try { res.status(201).json(await store.confirmSale(req.params.id, req.body)); } catch (err) { next(err); }
});

router.get('/sales', async (req, res, next) => {
  try {
    const { company, from, to, state, month } = req.query;
    res.json(await store.listSales({ company, from, to, state, month }));
  } catch (err) { next(err); }
});

// ---- Conciliacoes -------------------------------------------------------
router.get('/reconciliations', async (req, res, next) => {
  try { res.json({ batches: await store.listReconciliations(req.query) }); } catch (err) { next(err); }
});

router.get('/reconciliations/:id', async (req, res, next) => {
  try {
    const batch = await store.getReconciliation(req.params.id);
    if (!batch) return res.status(404).json({ error: 'Lote nao encontrado' });
    res.json(batch);
  } catch (err) { next(err); }
});

router.post('/reconciliations', async (req, res, next) => {
  try { res.status(201).json(await store.createReconciliation(req.body)); } catch (err) { next(err); }
});

router.post('/reconciliations/:id/ready', async (req, res, next) => {
  try { res.json(await store.updateReconciliationStatus(req.params.id, 'ready')); } catch (err) { next(err); }
});

router.post('/reconciliations/:id/paid', async (req, res, next) => {
  try { res.json(await store.updateReconciliationStatus(req.params.id, 'paid', req.body)); } catch (err) { next(err); }
});

router.post('/reconciliations/:id/cancel', async (req, res, next) => {
  try { res.json(await store.updateReconciliationStatus(req.params.id, 'cancelled')); } catch (err) { next(err); }
});

router.get('/reconciliations/:id/export.csv', async (req, res, next) => {
  try {
    const batch = await store.getReconciliation(req.params.id);
    if (!batch) return res.status(404).json({ error: 'Lote nao encontrado' });
    const rows = [
      ['Empresa', `${batch.companyCode} - ${batch.companyNameSnapshot}`],
      ['Status', batch.status], ['Chave Pix', batch.pixKeySnapshot], ['Total', money(batch.totalAmountCents)], [],
      ['Item', 'Titulo', 'Data da venda', 'Valor da venda', 'Ajuste', 'Valor devido'],
      ...batch.sales.map((s) => [s.itemRef, s.itemTitleSnapshot, s.soldAt, money(s.saleAmountCents), money(s.adjustmentCents), money(s.payableAmountCents)]),
    ];
    sendCsv(res, `conciliacao-${batch.companyCode}-${batch.id.slice(0, 8)}.csv`, rows);
  } catch (err) { next(err); }
});

// ---- Fechamentos mensais -----------------------------------------------
router.get('/reports/monthly', async (req, res, next) => {
  try { res.json(await store.getMonthlyReport(req.query.month)); } catch (err) { next(err); }
});

router.post('/reports/monthly/:month/generate', async (req, res, next) => {
  try { res.json(await store.generateMonthlyReport(req.params.month)); } catch (err) { next(err); }
});

router.post('/reports/monthly/:month/close', async (req, res, next) => {
  try { res.json(await store.generateMonthlyReport(req.params.month, { close: true })); } catch (err) { next(err); }
});

router.get('/reports/monthly/:month/overview.csv', async (req, res, next) => {
  try {
    const report = await store.getMonthlyReport(req.params.month);
    const o = report.overview;
    const rows = [
      ['Fechamento', req.params.month], ['Status', report.status],
      ['Empresas', o.companyCount], ['Itens', o.itemCount], ['Valor bruto', money(o.saleAmountCents)],
      ['Ajustes', money(o.adjustmentCents)], ['Valor devido', money(o.payableAmountCents)],
      ['Pendente', money(o.pendingAmountCents)], ['Em conciliacao', money(o.batchedAmountCents)], ['Pago', money(o.paidAmountCents)], [],
      ['Empresa', 'Itens', 'Valor bruto', 'Ajustes', 'Valor devido', 'Pendente', 'Em conciliacao', 'Pago'],
      ...report.byCompany.map((c) => [`${c.companyCode} - ${c.companyName}`, c.itemCount, money(c.saleAmountCents), money(c.adjustmentCents), money(c.payableAmountCents), money(c.pendingAmountCents), money(c.batchedAmountCents), money(c.paidAmountCents)]),
    ];
    sendCsv(res, `fechamento-${req.params.month}-geral.csv`, rows);
  } catch (err) { next(err); }
});

router.get('/reports/monthly/:month/companies/:code.csv', async (req, res, next) => {
  try {
    const report = await store.getMonthlyReport(req.params.month);
    const company = report.byCompany.find((c) => c.companyCode === req.params.code);
    if (!company) return res.status(404).json({ error: 'Empresa sem vendas neste fechamento' });
    const items = report.items.filter((s) => s.companyCode === req.params.code);
    const rows = [
      ['Empresa', `${company.companyCode} - ${company.companyName}`], ['Fechamento', req.params.month], ['Status', report.status],
      ['Itens', company.itemCount], ['Valor devido', money(company.payableAmountCents)], [],
      ['Item', 'Titulo', 'Data da venda', 'Valor da venda', 'Ajuste', 'Valor devido', 'Conciliacao'],
      ...items.map((s) => [s.itemRef, s.itemTitleSnapshot, s.soldAt, money(s.saleAmountCents), money(s.adjustmentCents), money(s.payableAmountCents), s.reconciliationState]),
    ];
    sendCsv(res, `fechamento-${req.params.month}-empresa-${req.params.code}.csv`, rows);
  } catch (err) { next(err); }
});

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
