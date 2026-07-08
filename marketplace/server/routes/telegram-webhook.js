// Recebe atualizacoes do Telegram por WEBHOOK (uma por requisicao) — modo usado no
// Vercel/serverless, onde nao ha processo permanente para o long-polling.
import { Router } from 'express';
import { config } from '../config.js';
import { saveFromUrl } from '../lib/images.js';
import { ingestAd } from '../ingest/create.js';
import * as store from '../store.js';

export const telegramWebhook = Router();

const api = (m) => `https://api.telegram.org/bot${config.telegram.token}/${m}`;
const FILE = (p) => `https://api.telegram.org/file/bot${config.telegram.token}/${p}`;

async function tg(method, body) {
  const r = await fetch(api(method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return data.result;
}
async function reply(chatId, text) {
  try {
    await tg('sendMessage', { chat_id: chatId, text });
  } catch {}
}
async function downloadBest(photo) {
  const best = photo[photo.length - 1];
  const f = await tg('getFile', { file_id: best.file_id });
  if (!f?.file_path) throw new Error('getFile sem file_path');
  return saveFromUrl(FILE(f.file_path), { mime: 'image/jpeg' });
}

telegramWebhook.post('/', async (req, res) => {
  // Verificacao do segredo definido no setWebhook (se configurado).
  if (
    config.telegram.webhookSecret &&
    req.headers['x-telegram-bot-api-secret-token'] !== config.telegram.webhookSecret
  ) {
    return res.sendStatus(401);
  }
  // IMPORTANTE (serverless): processa ANTES de responder. No Vercel a funcao e
  // congelada assim que a resposta e enviada; responder 200 antes mataria o
  // download da imagem + insert no banco no meio do caminho.
  try {
    await handleUpdate(req.body);
  } catch (e) {
    console.error('[telegram-webhook]', e.message);
  }
  res.sendStatus(200); // sempre 200 para o Telegram nao ficar reenviando
});

async function handleUpdate(update) {
  const msg = update?.message || update?.channel_post;
  if (!msg) return;
  const chatId = msg.chat.id;
  const from = msg.from;

  if (config.telegram.allowedIds.length && !config.telegram.allowedIds.includes(String(from?.id))) {
    return reply(chatId, 'Voce nao tem permissao para enviar anuncios.');
  }
  if (msg.text?.startsWith('/')) {
    return reply(chatId, 'Envie a foto do produto com a legenda: Titulo / descricao / R$ preco.');
  }
  if (!msg.photo?.length) {
    return reply(chatId, 'Envie ao menos uma foto com a legenda.');
  }

  const imagePath = await downloadBest(msg.photo);

  // Album (media group): sem timer em memoria, agrupamos pelo banco. Se ja existe um
  // anuncio recente com o mesmo mediaGroupId, anexamos a foto a ele.
  // Obs.: em serverless dois updates do mesmo album podem chegar concorrentes e, no
  // pior caso, gerar 2 anuncios para o mesmo album — o operador junta na revisao.
  if (msg.media_group_id) {
    const recent = await store.listAds({ source: 'telegram', sort: 'recent' });
    const same = recent.find(
      (a) =>
        a.sourceMeta?.mediaGroupId === String(msg.media_group_id) &&
        Date.now() - new Date(a.createdAt).getTime() < 60_000
    );
    if (same) {
      await store.addImages(same.id, [imagePath]);
      return;
    }
  }

  const { ad, autoPublished } = await ingestAd({
    text: msg.caption || '',
    imagePaths: [imagePath],
    source: 'telegram',
    sourceMeta: {
      chatId,
      userId: from?.id,
      username: from?.username,
      mediaGroupId: msg.media_group_id ? String(msg.media_group_id) : null,
    },
    contact: from?.username ? `@${from.username} (Telegram)` : null,
  });
  await reply(chatId, `Recebido: "${ad.title}" — ${autoPublished ? 'publicado' : 'em revisao'}.`);
}
