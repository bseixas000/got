// Bot do Telegram via long-polling (getUpdates). Nao precisa de URL publica nem
// de webhook: funciona em qualquer servidor com acesso de saida a internet.
//
// Fluxo: o operador manda uma ou mais fotos com uma legenda ("Titulo\nDescricao\nR$ 999").
// O bot baixa as imagens, junta um album (media group) num unico anuncio e cria no backlog.
import { config } from '../config.js';
import { saveFromUrl } from '../lib/images.js';
import { ingestAd } from './create.js';
import { formatPrice } from '../routes/ads.js';

const API = (token, method) => `https://api.telegram.org/bot${token}/${method}`;
const FILE = (token, filePath) => `https://api.telegram.org/file/bot${token}/${filePath}`;

let running = false;
let offset = 0;

// Buffer de albuns: o Telegram envia cada foto de um album como uma mensagem
// separada (mesmo media_group_id). Agrupamos por um curto periodo antes de criar.
const albums = new Map(); // media_group_id -> { photos:[], caption, chatId, from, timer }

async function tg(method, body) {
  const res = await fetch(API(config.telegram.token, method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || res.status}`);
  return data.result;
}

async function sendMessage(chatId, text) {
  try {
    await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML' });
  } catch (err) {
    console.error('[telegram] sendMessage falhou:', err.message);
  }
}

function isAllowed(from) {
  const allow = config.telegram.allowedIds;
  if (!allow.length) return true;
  return allow.includes(String(from?.id));
}

// Pega a melhor resolucao de uma lista de "photo sizes" e baixa para o disco.
async function downloadPhoto(photoSizes) {
  const best = photoSizes[photoSizes.length - 1]; // maior resolucao
  const file = await tg('getFile', { file_id: best.file_id });
  const url = FILE(config.telegram.token, file.file_path);
  return saveFromUrl(url, { mime: 'image/jpeg' });
}

async function finalizeAlbum(groupId) {
  const album = albums.get(groupId);
  if (!album) return;
  albums.delete(groupId);
  await createFromPhotos(album.chatId, album.from, album.photos, album.caption);
}

async function createFromPhotos(chatId, from, photoSizesList, caption) {
  try {
    const imagePaths = [];
    for (const sizes of photoSizesList) {
      try {
        imagePaths.push(await downloadPhoto(sizes));
      } catch (err) {
        console.error('[telegram] download de foto falhou:', err.message);
      }
    }
    const { ad, autoPublished } = await ingestAd({
      text: caption || '',
      imagePaths,
      source: 'telegram',
      sourceMeta: { chatId, userId: from?.id, username: from?.username, name: from?.first_name },
      contact: from?.username ? `@${from.username} (Telegram)` : null,
    });

    const preco = formatPrice(ad.price, ad.currency);
    const estado = autoPublished ? '✅ publicado no catalogo' : '🕓 enviado para revisao';
    await sendMessage(
      chatId,
      `Recebido! <b>${escapeHtml(ad.title)}</b>\nPreco: ${escapeHtml(preco)}\nImagens: ${ad.images.length}\nStatus: ${estado}.`
    );
  } catch (err) {
    console.error('[telegram] falha ao criar anuncio:', err.message);
    await sendMessage(chatId, '❌ Ops, nao consegui processar esse anuncio. Tente novamente.');
  }
}

function escapeHtml(s = '') {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

async function handleUpdate(update) {
  const msg = update.message || update.channel_post;
  if (!msg) return;
  const chatId = msg.chat.id;
  const from = msg.from;

  if (!isAllowed(from)) {
    await sendMessage(chatId, 'Desculpe, voce nao tem permissao para enviar anuncios por aqui.');
    return;
  }

  // Comandos simples
  if (msg.text && msg.text.startsWith('/')) {
    const cmd = msg.text.split(/\s+/)[0].toLowerCase();
    if (cmd === '/start' || cmd === '/ajuda' || cmd === '/help') {
      await sendMessage(
        chatId,
        'Ola! Envie a <b>foto do produto</b> com uma legenda no formato:\n\n' +
          '<code>Titulo do anuncio\nDescricao...\nR$ 999,00</code>\n\n' +
          'Voce pode mandar varias fotos de uma vez (album). O anuncio vai para revisao no painel.'
      );
    }
    return;
  }

  // Fotos
  if (msg.photo && msg.photo.length) {
    if (msg.media_group_id) {
      // Faz parte de um album -> acumula e agenda o fechamento.
      const gid = msg.media_group_id;
      const entry = albums.get(gid) || { photos: [], caption: '', chatId, from, timer: null };
      entry.photos.push(msg.photo);
      if (msg.caption) entry.caption = msg.caption;
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => finalizeAlbum(gid), 2500);
      albums.set(gid, entry);
    } else {
      await createFromPhotos(chatId, from, [msg.photo], msg.caption || '');
    }
    return;
  }

  // Documento que e imagem (foto enviada como arquivo)
  if (msg.document && /^image\//.test(msg.document.mime_type || '')) {
    try {
      const file = await tg('getFile', { file_id: msg.document.file_id });
      const path = await saveFromUrl(FILE(config.telegram.token, file.file_path), { mime: msg.document.mime_type });
      const { ad, autoPublished } = await ingestAd({
        text: msg.caption || '',
        imagePaths: [path],
        source: 'telegram',
        sourceMeta: { chatId, userId: from?.id, username: from?.username },
        contact: from?.username ? `@${from.username} (Telegram)` : null,
      });
      await sendMessage(
        chatId,
        `Recebido! <b>${escapeHtml(ad.title)}</b> — ${autoPublished ? 'publicado' : 'em revisao'}.`
      );
    } catch (err) {
      console.error('[telegram] documento:', err.message);
    }
    return;
  }

  // Texto solto sem foto
  if (msg.text) {
    await sendMessage(chatId, 'Para criar um anuncio, envie ao menos uma foto com a legenda. Use /ajuda.');
  }
}

async function poll() {
  while (running) {
    try {
      const updates = await tg('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'channel_post'] });
      for (const u of updates) {
        offset = u.update_id + 1;
        handleUpdate(u).catch((e) => console.error('[telegram] update:', e.message));
      }
    } catch (err) {
      console.error('[telegram] polling erro:', err.message);
      await new Promise((r) => setTimeout(r, 5000)); // espera antes de tentar de novo
    }
  }
}

export async function startTelegram() {
  if (!config.telegram.enabled) return;
  try {
    // Remove qualquer webhook antigo para poder usar long-polling.
    await tg('deleteWebhook', { drop_pending_updates: false });
    const me = await tg('getMe', {});
    running = true;
    poll();
    console.log(`[telegram] bot @${me.username} ativo (long-polling).`);
  } catch (err) {
    console.error('[telegram] nao foi possivel iniciar o bot:', err.message);
  }
}

export function stopTelegram() {
  running = false;
}
