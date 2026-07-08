// Ponto de entrada do servidor: serve o catalogo, o painel admin, a API
// e inicia as integracoes de ingestao (Telegram, e-mail, WhatsApp).
import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { router as adsRouter } from './routes/ads.js';
import { router as adminRouter } from './routes/admin.js';
import { startTelegram } from './ingest/telegram.js';
import { startEmail } from './ingest/email.js';
import { whatsappRouter, whatsappEnabled } from './ingest/whatsapp.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Imagens enviadas (fotos dos anuncios).
app.use('/uploads', express.static(config.uploadsDir, { maxAge: '7d' }));

// API
app.use('/api', adsRouter);
app.use('/api/admin', adminRouter);

// Webhook do WhatsApp (so responde de fato quando configurado).
app.use('/webhook/whatsapp', whatsappRouter);

// Healthcheck
app.get('/health', (_req, res) => res.json({ ok: true, ingest: activeChannels() }));

// Frontend estatico: /  -> catalogo,  /admin -> painel
app.use(express.static(config.publicDir, { extensions: ['html'] }));
app.get('/admin', (_req, res) => res.sendFile(path.join(config.publicDir, 'admin.html')));
app.get('/', (_req, res) => res.sendFile(path.join(config.publicDir, 'index.html')));

// Tratador de erros (ex.: erro de upload do multer).
app.use((err, _req, res, _next) => {
  console.error('[http] erro:', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Erro interno' });
});

function activeChannels() {
  const list = [];
  if (config.telegram.enabled) list.push('telegram');
  if (config.email.enabled) list.push('email');
  if (whatsappEnabled()) list.push('whatsapp');
  return list;
}

app.listen(config.port, () => {
  console.log('');
  console.log('  Marketplace de anuncios');
  console.log('  ------------------------------------------');
  console.log(`  Catalogo (cliente):  http://localhost:${config.port}/`);
  console.log(`  Painel (admin):      http://localhost:${config.port}/admin`);
  console.log(`  Modo de ingestao:    ${config.ingestMode}`);
  const channels = activeChannels();
  console.log(`  Canais ativos:       ${channels.length ? channels.join(', ') : 'nenhum (configure o .env)'}`);
  if (config.adminPassword === 'troque-esta-senha') {
    console.log('  \x1b[33m! Aviso: a senha do admin ainda e a padrao. Defina ADMIN_PASSWORD no .env.\x1b[0m');
  }
  console.log('');

  // Inicia integracoes (cada uma so liga se estiver configurada no .env).
  startTelegram();
  startEmail();
  if (whatsappEnabled()) console.log('[whatsapp] webhook ativo em /webhook/whatsapp');
});
