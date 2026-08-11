// Rotas publicas do catalogo (leitura + reserva com Pix).
import { Router } from 'express';
import * as store from '../store.js';
import { config, absoluteUrl } from '../config.js';
import { buildPixPayload } from '../lib/pix.js';
import { isValidCpf, maskCpf } from '../lib/cpf.js';
import { sendReservationEmail, pixQrDataUrl } from '../lib/mailer.js';
import { isValidToken } from '../middleware/auth.js';

export const router = Router();

// Formata um anuncio para o cliente: expande URLs de imagem e formata o preco.
// PRIVACIDADE: NUNCA inclua aqui campos internos como companyCode/companyName —
// esta view alimenta todas as rotas publicas (lista, detalhe, reserva).
export function publicView(ad) {
  return {
    id: ad.id,
    ref: ad.ref || null,
    title: ad.title,
    price: ad.price,
    priceText: ad.priceText,
    priceFormatted: formatPrice(ad.price, ad.currency),
    currency: ad.currency,
    description: ad.description,
    category: ad.category,
    contact: ad.contact,
    images: (ad.images || []).map(absoluteUrl),
    views: ad.views || 0,
    createdAt: ad.createdAt,
    publishedAt: ad.publishedAt,
  };
}

export function formatPrice(price, currency = config.currency) {
  if (price == null) return 'A combinar';
  try {
    return new Intl.NumberFormat(config.locale, { style: 'currency', currency }).format(price);
  } catch {
    return `${currency} ${price}`;
  }
}

// Conjunto de ids de anuncios com reserva ativa (nao expirada).
async function reservedAdIdSet() {
  const active = await store.listReservations({ status: 'active' });
  const now = Date.now();
  return new Set(active.filter((r) => new Date(r.expiresAt).getTime() > now).map((r) => r.adId));
}

// GET /api/ads  -> anuncios publicados e nao vendidos
router.get('/ads', async (req, res, next) => {
  try {
    const { search, category, sort } = req.query;
    const ads = await store.listAds({ status: 'published', search, category, sort, sold: false });
    const reserved = await reservedAdIdSet();
    res.json({
      ads: ads.map((a) => ({ ...publicView(a), reserved: reserved.has(a.id) })),
      count: ads.length,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/ads/:id -> um anuncio publicado (conta uma visualizacao)
router.get('/ads/:id', async (req, res, next) => {
  try {
    const ad = await store.getAd(req.params.id);
    if (!ad || ad.status !== 'published' || ad.soldAt) return res.status(404).json({ error: 'Anuncio nao encontrado' });
    // Incrementa a visualizacao ANTES de responder (em serverless a funcao e
    // congelada apos a resposta). Falha no contador nao derruba o detalhe.
    // Nao mutamos `ad` aqui: no modo JSON o getAd devolve a referencia viva do
    // store, e o increment ja a atualizou — mutar de novo dobraria a contagem.
    // Visitas do OPERADOR nao contam: o painel/catalogo envia o token de admin
    // no header x-admin-token, e so pulamos a contagem se ele for valido.
    const isOperator = isValidToken(req.headers['x-admin-token'] || '');
    let views = ad.views || 0;
    if (!isOperator) {
      views += 1;
      try {
        await store.incrementAdViews(ad.id);
        // Evento para a serie temporal de visualizacoes deste anuncio.
        await store.trackEvent({ type: 'ad', path: ad.ref || ad.id, adId: ad.id });
      } catch (e) {
        views = ad.views || 0;
        console.error('[views]', e.message);
      }
    }
    const active = await store.activeReservation(ad.id);
    res.json({ ...publicView(ad), views, reserved: Boolean(active), reservedUntil: active ? active.expiresAt : null });
  } catch (err) {
    next(err);
  }
});

// POST /api/track -> eventos de navegacao do catalogo (pageviews/sessoes).
// Aceita { vid, sid, events: [{ t: 'pv', path }] } e responde rapido.
router.post('/track', async (req, res) => {
  try {
    const b = req.body || {};
    const vid = String(b.vid || '').slice(0, 40);
    const sid = String(b.sid || '').slice(0, 40);
    const events = Array.isArray(b.events) ? b.events.slice(0, 10) : [];
    for (const e of events) {
      if (e && e.t === 'pv') {
        await store.trackEvent({ type: 'pv', path: String(e.path || '/'), vid, sid });
      }
    }
    res.status(204).end();
  } catch (err) {
    console.error('[track]', err.message);
    res.status(204).end(); // analytics nunca quebra o cliente
  }
});

// POST /api/ads/:id/reserve -> cria uma reserva de 8h e devolve o Pix
router.post('/ads/:id/reserve', async (req, res, next) => {
  try {
    const ad = await store.getAd(req.params.id);
    if (!ad || ad.status !== 'published') return res.status(404).json({ error: 'Anuncio nao encontrado' });
    if (ad.soldAt) return res.status(409).json({ error: 'Este anuncio ja foi vendido' });

    const { name, email, cpf } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Informe seu nome' });
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email).trim()))
      return res.status(400).json({ error: 'Informe um e-mail valido' });

    let cpfMasked = null;
    if (cpf && String(cpf).trim()) {
      if (!isValidCpf(cpf)) return res.status(400).json({ error: 'CPF invalido' });
      cpfMasked = maskCpf(cpf);
    }

    if (!config.pix.enabled) return res.status(503).json({ error: 'Pagamento por Pix nao configurado' });

    // Libera reservas vencidas antes de checar/criar: o indice unico de "uma reserva
    // ativa por anuncio" nao olha a expiracao, entao uma reserva vencida ainda
    // marcada como ativa bloquearia uma reserva nova ate o cron rodar.
    await store.releaseExpiredReservations().catch(() => {});

    // Ja reservado?
    if (await store.activeReservation(ad.id)) return res.status(409).json({ error: 'Este anuncio ja esta reservado' });

    const txid = (ad.ref || '').replace(/[^A-Za-z0-9]/g, '') || undefined;
    const pixCode = buildPixPayload({
      key: config.pix.key,
      name: config.pix.merchantName,
      city: config.pix.merchantCity,
      amount: ad.price,
      txid,
      description: config.pix.description || ad.ref || ad.title,
    });
    const expiresAt = new Date(Date.now() + config.reserveHours * 3600 * 1000).toISOString();

    let reservation;
    try {
      reservation = await store.createReservation({
        adId: ad.id,
        buyerName: String(name).trim(),
        buyerEmail: String(email).trim(),
        cpfMasked,
        status: 'active',
        pixTxid: txid || null,
        amount: ad.price,
        expiresAt,
      });
    } catch (err) {
      if (err.code === 'RESERVED') return res.status(409).json({ error: 'Este anuncio ja esta reservado' });
      throw err;
    }

    // QR para exibir na hora (nao falha a reserva se der erro).
    let pixQr = null;
    try {
      pixQr = await pixQrDataUrl(pixCode);
    } catch (e) {
      console.error('[reserve] qr:', e.message);
    }

    // E-mail com QR + copia-e-cola (assincrono, nao bloqueia a resposta).
    sendReservationEmail({ to: String(email).trim(), ad: publicView(ad), pixCode, expiresAt }).catch((e) =>
      console.error('[reserve] email:', e.message)
    );

    res.status(201).json({
      reservationId: reservation.id,
      ref: ad.ref,
      pixCode,
      pixQr,
      amount: ad.price,
      priceFormatted: formatPrice(ad.price, ad.currency),
      expiresAt,
      emailed: config.smtp.enabled,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/categories -> categorias disponiveis
router.get('/categories', async (_req, res, next) => {
  try {
    res.json({ categories: await store.categories() });
  } catch (err) {
    next(err);
  }
});

// GET /api/config -> informacoes publicas para o frontend
router.get('/config', (_req, res) => {
  res.json({ currency: config.currency, locale: config.locale, pix: config.pix.enabled, ga: config.analytics.gaId || null });
});
