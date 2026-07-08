// Monta a app Express (rotas + estatico) e a exporta. NAO chama listen nem inicia
// pollers — isso permite reutiliza-la tanto no servidor local (server/index.js)
// quanto como funcao serverless no Vercel (api/index.js).
import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { router as adsRouter } from './routes/ads.js';
import { router as adminRouter } from './routes/admin.js';
import { telegramWebhook } from './routes/telegram-webhook.js';
import { cronRouter } from './routes/cron.js';
import { whatsappRouter, whatsappEnabled } from './ingest/whatsapp.js';

export function activeChannels() {
  const list = [];
  if (config.telegram.enabled) list.push(`telegram(${config.telegram.mode})`);
  if (config.email.enabled) list.push('email');
  if (whatsappEnabled()) list.push('whatsapp');
  return list;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Imagens locais (modo disco). No Supabase Storage as URLs sao servidas pelo proprio Supabase.
app.use('/uploads', express.static(config.uploadsDir, { maxAge: '7d' }));

// API
app.use('/api', adsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/cron', cronRouter);

// Webhooks de ingestao
app.use('/webhook/telegram', telegramWebhook);
app.use('/webhook/whatsapp', whatsappRouter);

// Healthcheck
app.get('/health', (_req, res) =>
  res.json({
    ok: true,
    ingest: activeChannels(),
    backend: config.supabase.enabled ? 'supabase' : 'json',
    ai: config.ai.enabled ? config.ai.model : false,
  })
);

// Frontend estatico: /  -> catalogo,  /admin -> painel
app.use(express.static(config.publicDir, { extensions: ['html'] }));
app.get('/admin', (_req, res) => res.sendFile(path.join(config.publicDir, 'admin.html')));
app.get('/', (_req, res) => res.sendFile(path.join(config.publicDir, 'index.html')));

// Tratador de erros (ex.: erro de upload do multer ou falha do backend).
app.use((err, _req, res, _next) => {
  console.error('[http] erro:', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Erro interno' });
});

export default app;
