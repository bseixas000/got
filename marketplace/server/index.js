// Servidor local (long-running): sobe a app e inicia os pollers de ingestao.
// No Vercel a entrada e api/index.js (serverless), que NAO inicia pollers —
// la o Telegram usa webhook e o e-mail usa Vercel Cron.
import app, { activeChannels } from './app.js';
import { config } from './config.js';
import { startTelegram } from './ingest/telegram.js';
import { startEmail } from './ingest/email.js';

app.listen(config.port, () => {
  console.log('');
  console.log('  Marketplace de anuncios');
  console.log('  ------------------------------------------');
  console.log(`  Catalogo (cliente):  http://localhost:${config.port}/`);
  console.log(`  Painel (admin):      http://localhost:${config.port}/admin`);
  console.log(`  Backend de dados:    ${config.supabase.enabled ? 'Supabase' : 'arquivo JSON (local)'}`);
  console.log(`  Modo de ingestao:    ${config.ingestMode}`);
  console.log(`  Extracao por IA:     ${config.ai.enabled ? config.ai.model + ' (OpenRouter)' : 'desligada (regex)'}`);
  const channels = activeChannels();
  console.log(`  Canais ativos:       ${channels.length ? channels.join(', ') : 'nenhum (configure o .env)'}`);
  if (config.adminPassword === 'troque-esta-senha') {
    console.log('  \x1b[33m! Aviso: a senha do admin ainda e a padrao. Defina ADMIN_PASSWORD no .env.\x1b[0m');
  }
  console.log('');

  // Telegram: long-polling no modo local; no modo webhook nao inicia o loop.
  if (config.telegram.mode === 'polling') startTelegram();
  // E-mail: polling por intervalo no local (no Vercel e o cron que chama pollOnce).
  startEmail();
  if (whatsappActive()) console.log('[whatsapp] webhook ativo em /webhook/whatsapp');
});

function whatsappActive() {
  return config.whatsapp.enabled && config.whatsapp.token && config.whatsapp.phoneId;
}
