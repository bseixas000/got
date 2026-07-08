// Ponto unico onde um conteudo recebido (Telegram, e-mail, WhatsApp) vira um anuncio.
// Aplica o parser e respeita o modo de ingestao (backlog x auto).
import * as store from '../store.js';
import { config } from '../config.js';
import { parseAd } from './parser.js';

/**
 * @param {object} input
 * @param {string} [input.text]      texto/legenda livre
 * @param {string} [input.subject]   assunto (e-mail) -> vira titulo
 * @param {string[]} [input.imagePaths]  imagens ja salvas (URL ou caminho relativo)
 * @param {'telegram'|'email'|'whatsapp'|'manual'} input.source
 * @param {object} [input.sourceMeta]
 * @param {string} [input.contact]
 * @returns {Promise<{ad: object, parsed: object, autoPublished: boolean}>}
 */
export async function ingestAd({ text = '', subject = '', imagePaths = [], source, sourceMeta = null, contact = null }) {
  const parsed = parseAd(text, subject);

  // Modo "auto": publica direto quando o parser tem confianca (titulo + preco).
  const autoPublished = config.ingestMode === 'auto' && parsed.confident;

  const ad = await store.createAd({
    title: parsed.title,
    price: parsed.price,
    priceText: parsed.priceText,
    description: parsed.description,
    category: parsed.category,
    contact,
    images: imagePaths,
    source,
    sourceMeta,
    status: autoPublished ? 'published' : 'backlog',
  });

  console.log(`[ingest] novo anuncio via ${source}: "${ad.title}" (${ad.images.length} img) -> ${ad.status}`);
  return { ad, parsed, autoPublished };
}
