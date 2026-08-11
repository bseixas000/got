// Bot do Telegram via long-polling (getUpdates) — modo local, sem webhook.
// A logica da conversa (rascunho por chat, checklist de completude) fica em
// telegram-flow.js, compartilhada com o webhook do Vercel.
import { config } from '../config.js';
import { tg, handleTelegramMessage } from './telegram-flow.js';

let running = false;
let offset = 0;

async function poll() {
  while (running) {
    try {
      const updates = await tg('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'channel_post'] });
      for (const u of updates) {
        offset = u.update_id + 1;
        const msg = u.message || u.channel_post;
        if (msg) handleTelegramMessage(msg).catch((e) => console.error('[telegram] update:', e.message));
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
