// Ponto unico onde um conteudo recebido (Telegram, e-mail, WhatsApp) vira um anuncio.
// Aplica o parser e respeita o modo de ingestao (backlog x auto).
import * as store from '../store.js';
import { config } from '../config.js';
import { parseAdSmart } from './ai-parser.js';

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
  // Usa IA (OpenRouter) quando configurada — inclusive lendo a imagem — com
  // fallback automatico para o parser por regex.
  const parsed = await parseAdSmart({ text, subject, imagePaths });

  // Modo "auto": publica direto quando o parser tem confianca (titulo + preco).
  const autoPublished = config.ingestMode === 'auto' && parsed.confident;

  // Empresa padrao (DEFAULT_COMPANY_CODE): so aplica se existir no cadastro,
  // para nao quebrar a FK no Postgres com um codigo digitado errado no env.
  let companyCode = null;
  if (config.defaultCompanyCode) {
    try {
      if (await store.getCompany(config.defaultCompanyCode)) companyCode = config.defaultCompanyCode;
      else console.warn(`[ingest] DEFAULT_COMPANY_CODE=${config.defaultCompanyCode} nao cadastrada; anuncio sem empresa.`);
    } catch (e) {
      console.error('[ingest] falha ao checar empresa padrao:', e.message);
    }
  }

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
    companyCode,
  });

  console.log(
    `[ingest] novo anuncio via ${source} (parser: ${parsed.via}): "${ad.title}" (${ad.images.length} img) -> ${ad.status}`
  );
  return { ad, parsed, autoPublished };
}
