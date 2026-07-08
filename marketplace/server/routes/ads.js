// Rotas publicas do catalogo (somente leitura, apenas anuncios publicados).
import { Router } from 'express';
import * as store from '../db.js';
import { config, absoluteUrl } from '../config.js';

export const router = Router();

// Formata um anuncio para o cliente: expande URLs de imagem e formata o preco.
export function publicView(ad) {
  return {
    id: ad.id,
    title: ad.title,
    price: ad.price,
    priceText: ad.priceText,
    priceFormatted: formatPrice(ad.price, ad.currency),
    currency: ad.currency,
    description: ad.description,
    category: ad.category,
    contact: ad.contact,
    images: (ad.images || []).map(absoluteUrl),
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

// GET /api/ads  -> lista de anuncios publicados (com busca/filtro/ordenacao)
router.get('/ads', (req, res) => {
  const { search, category, sort } = req.query;
  const ads = store.listAds({ status: 'published', search, category, sort });
  res.json({ ads: ads.map(publicView), count: ads.length });
});

// GET /api/ads/:id -> um anuncio publicado
router.get('/ads/:id', (req, res) => {
  const ad = store.getAd(req.params.id);
  if (!ad || ad.status !== 'published') return res.status(404).json({ error: 'Anuncio nao encontrado' });
  res.json(publicView(ad));
});

// GET /api/categories -> categorias disponiveis
router.get('/categories', (_req, res) => {
  res.json({ categories: store.categories() });
});

// GET /api/config -> informacoes publicas para o frontend
router.get('/config', (_req, res) => {
  res.json({ currency: config.currency, locale: config.locale });
});
