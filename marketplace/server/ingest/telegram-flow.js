// Fluxo de conversa do bot do Telegram, compartilhado entre o webhook (Vercel)
// e o long-polling (local).
//
// Regra de negocio: o anuncio SO e criado quando o rascunho estiver completo —
// pelo menos 1 foto, titulo, preco e descricao. Ate la, fotos e textos enviados
// pelo operador vao acumulando num rascunho por chat (persistido no banco, ja
// que em serverless nao ha memoria entre requisicoes). O bot responde sempre
// dizendo o que ja tem e o que falta.
//
// Comandos: /status (mostra o rascunho), /cancelar (descarta), /ajuda.
import { config } from '../config.js';
import * as store from '../store.js';
import { saveFromUrl } from '../lib/images.js';
import { ingestAd } from './create.js';
import { parseAd } from './parser.js';
import { formatPrice } from '../routes/ads.js';

const api = (m) => `https://api.telegram.org/bot${config.telegram.token}/${m}`;
const FILE = (p) => `https://api.telegram.org/file/bot${config.telegram.token}/${p}`;

export async function tg(method, body) {
  const res = await fetch(api(method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || res.status}`);
  return data.result;
}

async function defaultReply(chatId, text) {
  try {
    await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML' });
  } catch (err) {
    console.error('[telegram] sendMessage falhou:', err.message);
  }
}

// Baixa a melhor resolucao de uma foto (ou um documento de imagem) para o storage.
async function defaultDownload(msg) {
  if (msg.photo?.length) {
    const best = msg.photo[msg.photo.length - 1];
    const f = await tg('getFile', { file_id: best.file_id });
    return saveFromUrl(FILE(f.file_path), { mime: 'image/jpeg' });
  }
  if (msg.document && /^image\//.test(msg.document.mime_type || '')) {
    const f = await tg('getFile', { file_id: msg.document.file_id });
    return saveFromUrl(FILE(f.file_path), { mime: msg.document.mime_type });
  }
  return null;
}

const esc = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Avalia o rascunho: o que ja tem e o que falta para publicar.
export function checkDraft(draft) {
  const text = (draft?.text || '').trim();
  const images = draft?.images || [];
  const parsed = parseAd(text);

  const hasTitle = text.length > 0 && parsed.title !== 'Anuncio sem titulo' && parsed.title.length >= 3;
  // Descricao: precisa haver texto alem do titulo (detalhes do item).
  const hasDescription = hasTitle && parsed.description.trim().length >= 5 && parsed.description.trim() !== parsed.title;
  const hasPrice = parsed.price != null;
  const hasImages = images.length > 0;

  return {
    parsed,
    hasImages,
    hasTitle,
    hasPrice,
    hasDescription,
    complete: hasImages && hasTitle && hasPrice && hasDescription,
  };
}

// Monta a resposta de status do rascunho (checklist do que falta).
function statusMessage(draft, check) {
  const ok = (b) => (b ? '✅' : '❌');
  const lines = [
    '📋 <b>Rascunho do anúncio</b>',
    `${ok(check.hasImages)} Fotos: ${draft.images.length}`,
    `${ok(check.hasTitle)} Título${check.hasTitle ? ': ' + esc(check.parsed.title) : ' — primeira linha do texto'}`,
    `${ok(check.hasPrice)} Preço${check.hasPrice ? ': ' + esc(formatPrice(check.parsed.price)) : ' — ex.: R$ 1.200,00'}`,
    `${ok(check.hasDescription)} Descrição${check.hasDescription ? ': ok' : ' — detalhes do item (estado, modelo...)'}`,
  ];
  const missing = [];
  if (!check.hasImages) missing.push('a <b>foto</b> do produto');
  if (!check.hasTitle) missing.push('o <b>título</b> (primeira linha)');
  if (!check.hasPrice) missing.push('o <b>preço</b> (ex.: R$ 950)');
  if (!check.hasDescription) missing.push('a <b>descrição</b>');
  if (missing.length) {
    lines.push('', `Falta enviar: ${missing.join(', ')}.`, 'O anúncio sobe sozinho quando estiver completo. (/cancelar descarta)');
  }
  return lines.join('\n');
}

const HELP =
  'Para anunciar, envie:\n' +
  '1) A(s) <b>foto(s)</b> do produto\n' +
  '2) Um texto com <b>título</b> na primeira linha, <b>preço</b> e <b>descrição</b>:\n\n' +
  '<code>iPhone 13 128GB\nR$ 2.899,00\nBateria 89%, sem marcas, com caixa</code>\n\n' +
  'Pode mandar tudo junto (foto com legenda) ou aos poucos — eu vou juntando. ' +
  'O anúncio só sobe quando estiver completo.\n' +
  'Comandos: /status, /cancelar, /ajuda';

/**
 * Processa uma mensagem do Telegram (webhook ou polling).
 * @param {object} msg  update.message | update.channel_post
 * @param {object} [deps]  injecao para testes: { reply, download }
 */
export async function handleTelegramMessage(msg, deps = {}) {
  const reply = deps.reply || defaultReply;
  const download = deps.download || defaultDownload;
  if (!msg) return;

  const chatId = msg.chat.id;
  const from = msg.from;

  // Restricao opcional de remetentes.
  if (config.telegram.allowedIds.length && !config.telegram.allowedIds.includes(String(from?.id))) {
    return reply(chatId, 'Você não tem permissão para enviar anúncios por aqui.');
  }

  // ---- Comandos ----
  const text = (msg.text || '').trim();
  if (text.startsWith('/')) {
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');
    if (cmd === '/cancelar' || cmd === '/cancel') {
      await store.deleteTgDraft(chatId);
      return reply(chatId, '🗑️ Rascunho descartado. Envie novas fotos para começar outro anúncio.');
    }
    if (cmd === '/status') {
      const draft = (await store.getTgDraft(chatId)) || { text: '', images: [] };
      return reply(chatId, statusMessage(draft, checkDraft(draft)));
    }
    return reply(chatId, HELP); // /start, /ajuda, /help ou comando desconhecido
  }

  // ---- Acumula conteudo no rascunho ----
  let draft = (await store.getTgDraft(chatId)) || { text: '', images: [] };
  let changed = false;

  // Foto (ou imagem enviada como arquivo)
  if (msg.photo?.length || (msg.document && /^image\//.test(msg.document.mime_type || ''))) {
    try {
      const path = await download(msg);
      if (path) {
        draft.images = [...draft.images, path];
        changed = true;
      }
    } catch (err) {
      console.error('[telegram] download de foto falhou:', err.message);
      return reply(chatId, '❌ Não consegui baixar essa foto. Tente enviar de novo.');
    }
  }

  // Texto (mensagem ou legenda da foto) — vai acumulando.
  const incomingText = (msg.caption || msg.text || '').trim();
  if (incomingText) {
    draft.text = draft.text ? `${draft.text}\n${incomingText}` : incomingText;
    changed = true;
  }

  if (!changed) {
    return reply(chatId, 'Envie a foto do produto ou o texto do anúncio. Use /ajuda para ver o formato.');
  }

  draft = await store.saveTgDraft(chatId, draft);
  const check = checkDraft(draft);

  // ---- Completo? Cria o anuncio e limpa o rascunho ----
  if (check.complete) {
    try {
      const { ad, autoPublished } = await ingestAd({
        text: draft.text,
        imagePaths: draft.images,
        source: 'telegram',
        sourceMeta: { chatId, userId: from?.id, username: from?.username, name: from?.first_name },
        contact: from?.username ? `@${from.username} (Telegram)` : null,
      });
      await store.deleteTgDraft(chatId);
      const estado = autoPublished ? '✅ publicado no catálogo' : '🕓 enviado para revisão';
      return reply(
        chatId,
        `🎉 Anúncio <b>${esc(ad.ref || '')}</b> criado!\n<b>${esc(ad.title)}</b>\nPreço: ${esc(formatPrice(ad.price, ad.currency))}\nFotos: ${ad.images.length}\nStatus: ${estado}.`
      );
    } catch (err) {
      console.error('[telegram] falha ao criar anuncio:', err.message);
      return reply(chatId, '❌ Ops, não consegui criar o anúncio. O rascunho foi mantido — tente /status.');
    }
  }

  // ---- Incompleto: mostra o checklist do que falta ----
  return reply(chatId, statusMessage(draft, check));
}
