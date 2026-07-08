// Endpoints acionados pelo Vercel Cron. Substituem os loops permanentes (ex.: IMAP)
// que nao existem em serverless.
import { Router } from 'express';
import { config } from '../config.js';
import { pollOnce } from '../ingest/email.js';

export const cronRouter = Router();

// GET /api/cron/email-poll -> faz uma passada na caixa IMAP e cria anuncios no backlog.
cronRouter.get('/email-poll', async (req, res) => {
  // O Vercel Cron envia Authorization: Bearer <CRON_SECRET> quando CRON_SECRET esta setado.
  if (config.cronSecret) {
    const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
    if (!m || m[1] !== config.cronSecret) return res.sendStatus(401);
  }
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
