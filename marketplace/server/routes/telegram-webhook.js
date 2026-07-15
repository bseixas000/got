// Recebe atualizacoes do Telegram por WEBHOOK (uma por requisicao) — modo usado no
// Vercel/serverless. A logica da conversa (rascunho por chat, checklist de
// completude) fica em ingest/telegram-flow.js, compartilhada com o long-polling.
import { Router } from 'express';
import { config } from '../config.js';
import { handleTelegramMessage } from '../ingest/telegram-flow.js';

export const telegramWebhook = Router();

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
  // download da imagem + gravacao no meio do caminho.
  try {
    const msg = req.body?.message || req.body?.channel_post;
    if (msg) await handleTelegramMessage(msg);
  } catch (e) {
    console.error('[telegram-webhook]', e.message);
  }
  res.sendStatus(200); // sempre 200 para o Telegram nao ficar reenviando
});
