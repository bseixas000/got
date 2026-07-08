// Extracao de anuncio por IA via OpenRouter (formato compativel com a OpenAI).
// Retorna o MESMO formato do parser por regex (parser.js), para ser um drop-in.
// Se a IA nao estiver configurada ou falhar, o chamador usa o regex (parseAdSmart).
//
// Modelo configuravel por OPENROUTER_MODEL. Exemplos:
//   openai/gpt-4o-mini          (barato, com visao) [padrao]
//   anthropic/claude-3.5-sonnet (forte, com visao)
//   google/gemini-flash-1.5     (muito barato, com visao)
import { config, absoluteUrl } from '../config.js';
import { parseAd } from './parser.js';

const SYSTEM = `Voce extrai dados de um anuncio de classificados a partir de um texto e/ou imagem.
Responda APENAS com um objeto JSON valido (sem markdown, sem comentarios, sem texto extra) com as chaves:
{"title": string curto e descritivo (ate 80 caracteres),
 "price": number ou null (APENAS o numero, sem simbolo de moeda; null se nao houver preco),
 "priceText": string com o preco como aparece (ex: "R$ 1.200,00"),
 "description": string com os detalhes do produto,
 "category": string ou null (ex: Eletronicos, Veiculos, Imoveis, Moveis, Moda, Esporte, Servicos, ou outra adequada),
 "confident": boolean (true somente se voce tem certeza de title e price)}`;

// Extrai o primeiro objeto JSON de um texto que pode vir com cercas de codigo.
function extractJson(text) {
  if (!text) return null;
  const s = String(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

function normalize(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const priceRaw = obj.price;
  const price =
    priceRaw === null || priceRaw === undefined || priceRaw === ''
      ? null
      : Number(String(priceRaw).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  const title = String(obj.title || '').trim().slice(0, 90) || 'Anuncio sem titulo';
  return {
    title,
    price: Number.isFinite(price) ? price : null,
    priceText: String(obj.priceText || (Number.isFinite(price) ? String(price) : '')).trim(),
    description: String(obj.description || '').trim(),
    category: obj.category ? String(obj.category).trim() : null,
    confident: Boolean(obj.confident),
  };
}

/**
 * Chama o OpenRouter. Retorna o objeto parseado ou null (para acionar o fallback).
 * @param {{text?:string, subject?:string, imageUrls?:string[]}} input
 */
export async function parseAdAI({ text = '', subject = '', imageUrls = [] } = {}) {
  if (!config.ai.enabled) return null;

  const parts = [];
  if (subject) parts.push(`Assunto: ${subject}`);
  if (text) parts.push(`Texto/legenda: ${text}`);
  if (!parts.length) parts.push('(sem texto — extraia o que der da imagem)');

  // Monta o conteudo do usuario: texto + imagens (visao) quando houver URL publica.
  const content = [{ type: 'text', text: parts.join('\n') }];
  if (config.ai.vision) {
    for (const url of imageUrls.slice(0, 3)) content.push({ type: 'image_url', image_url: { url } });
  }

  const body = {
    model: config.ai.model,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: content.length > 1 ? content : content[0].text },
    ],
    temperature: 0.1,
    max_tokens: 500,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(`${config.ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.ai.apiKey}`,
        'X-Title': config.ai.appName,
        ...(config.publicUrl ? { 'HTTP-Referer': config.publicUrl } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`OpenRouter ${res.status}: ${t.slice(0, 160)}`);
    }
    const data = await res.json();
    let out = data?.choices?.[0]?.message?.content;
    if (Array.isArray(out)) out = out.map((c) => c.text || '').join('');
    return normalize(extractJson(out));
  } catch (err) {
    console.error('[ai-parser] falhou, usando regex:', err.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extrai os campos do anuncio usando IA (se configurada) com fallback para regex.
 * Aceita caminhos de imagem relativos ou absolutos; converte para URL para a visao.
 * @param {{text?:string, subject?:string, imagePaths?:string[]}} input
 */
export async function parseAdSmart({ text = '', subject = '', imagePaths = [] } = {}) {
  if (config.ai.enabled) {
    const imageUrls = (imagePaths || []).map(absoluteUrl).filter((u) => /^https?:\/\//i.test(u));
    const ai = await parseAdAI({ text, subject, imageUrls });
    if (ai) return { ...ai, via: 'ai' };
  }
  return { ...parseAd(text, subject), via: 'regex' };
}
