// Parser heuristico: recebe um texto livre (legenda do Telegram, corpo de e-mail)
// e tenta extrair titulo, preco e descricao de um anuncio.
//
// Gancho para IA: se um dia voce quiser usar um LLM para melhorar a extracao,
// basta trocar a implementacao de parseAd() por uma chamada ao modelo e manter
// o mesmo formato de retorno { title, price, priceText, description, confident }.

// Reconhece formatos como: R$ 1.200,00 | R$1200 | 1.200 reais | preco: 350 | valor 89,90
const PRICE_PATTERNS = [
  /r\$\s*([\d.]+(?:,\d{1,2})?)/i,
  /(?:pre[cç]o|valor|por)\s*:?\s*r?\$?\s*([\d.]+(?:,\d{1,2})?)/i,
  /([\d.]+(?:,\d{1,2})?)\s*(?:reais|conto)/i,
];

// Converte "1.200,50" (formato BR) para o numero 1200.5
function brNumber(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.'); // milhar . / decimal ,
  } else {
    // sem virgula: pontos sao separadores de milhar (1.200 -> 1200)
    s = s.replace(/\.(?=\d{3}\b)/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function extractPrice(text = '') {
  for (const re of PRICE_PATTERNS) {
    const m = text.match(re);
    if (m) {
      const price = brNumber(m[1]);
      if (price != null) return { price, priceText: m[0].trim() };
    }
  }
  return { price: null, priceText: '' };
}

// Tenta identificar uma categoria a partir de palavras-chave comuns.
const CATEGORY_HINTS = {
  Eletronicos: ['celular', 'iphone', 'notebook', 'tv', 'fone', 'tablet', 'playstation', 'xbox', 'monitor'],
  Veiculos: ['carro', 'moto', 'caminhonete', 'honda', 'toyota', 'fiat', 'volkswagen', 'km'],
  Imoveis: ['apartamento', 'casa', 'aluguel', 'terreno', 'quarto', 'kitnet', 'sala comercial'],
  Moveis: ['sofa', 'mesa', 'cadeira', 'guarda-roupa', 'cama', 'estante', 'armario'],
  Moda: ['camisa', 'vestido', 'tenis', 'sapato', 'bolsa', 'roupa', 'jaqueta'],
  Servicos: ['servico', 'conserto', 'aula', 'frete', 'pintura', 'diarista'],
};

export function guessCategory(text = '') {
  const t = text.toLowerCase();
  for (const [cat, words] of Object.entries(CATEGORY_HINTS)) {
    if (words.some((w) => t.includes(w))) return cat;
  }
  return null;
}

/**
 * Extrai os campos de um anuncio a partir de texto livre.
 * @param {string} text  legenda/corpo
 * @param {string} [subject]  assunto do e-mail (vira titulo, se existir)
 * @returns {{title:string, price:number|null, priceText:string, description:string, category:string|null, confident:boolean}}
 */
export function parseAd(text = '', subject = '') {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);

  const { price, priceText } = extractPrice(clean + ' ' + subject);

  // Titulo: assunto do e-mail se houver; senao a primeira linha da legenda.
  let title = (subject || '').trim();
  if (!title && lines.length) title = lines[0];
  if (title.length > 90) title = title.slice(0, 87).trim() + '...';
  if (!title) title = 'Anuncio sem titulo';

  // Descricao: texto completo, removendo a linha do preco isolada e (se veio da legenda)
  // a primeira linha que ja virou titulo.
  let descLines = lines.slice();
  if (!subject && descLines.length && descLines[0] === lines[0]) descLines = descLines.slice(1);
  let description = descLines.join('\n').trim();
  if (!description) description = clean;

  const category = guessCategory(clean + ' ' + subject);

  // Consideramos "confiavel" (para modo auto) quando temos preco e um titulo real.
  const confident = price != null && title !== 'Anuncio sem titulo' && title.length >= 3;

  return { title, price, priceText, description, category, confident };
}
