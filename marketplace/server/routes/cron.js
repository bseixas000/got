// Endpoints acionados pelo Vercel Cron. Substituem os loops permanentes (ex.: IMAP)
// que nao existem em serverless.
import { Router } from 'express';
import { config } from '../config.js';
import { pollOnce } from '../ingest/email.js';
import * as store from '../store.js';

export const cronRouter = Router();

// Valida o segredo enviado pelo Vercel Cron (Authorization: Bearer <CRON_SECRET>).
function cronAuthorized(req) {
  if (!config.cronSecret) return true;
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return Boolean(m && m[1] === config.cronSecret);
}

// GET /api/cron/email-poll -> faz uma passada na caixa IMAP e cria anuncios no backlog.
cronRouter.get('/email-poll', async (req, res) => {
  if (!cronAuthorized(req)) return res.sendStatus(401);
  if (!config.email.enabled) {
    return res.json({ ok: true, processed: 0, note: 'IMAP nao configurado' });
  }
  try {
    const processed = await pollOnce();
    res.json({ ok: true, processed });
  } catch (e) {
    console.error('[cron:email-poll]', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/cron/release-reservations -> libera reservas expiradas (item volta ao catalogo).
cronRouter.get('/release-reservations', async (req, res) => {
  if (!cronAuthorized(req)) return res.sendStatus(401);
  try {
    const released = await store.releaseExpiredReservations();
    res.json({ ok: true, released });
  } catch (e) {
    console.error('[cron:release-reservations]', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});
