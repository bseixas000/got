// Registra (ou remove) o webhook do Telegram apontando para o app no Vercel.
//
// Uso:
//   TELEGRAM_BOT_TOKEN=xxx PUBLIC_URL=https://SEU-APP.vercel.app \
//   TELEGRAM_WEBHOOK_SECRET=algum-segredo \
//   node cowork-deploy/scripts/set-telegram-webhook.mjs
//
//   # para remover o webhook (voltar ao long-polling local):
//   TELEGRAM_BOT_TOKEN=xxx node cowork-deploy/scripts/set-telegram-webhook.mjs --delete
const token = process.env.TELEGRAM_BOT_TOKEN;
const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const secret = process.env.TELEGRAM_WEBHOOK_SECRET || '';

if (!token) {
  console.error('Defina TELEGRAM_BOT_TOKEN.');
  process.exit(1);
}

const api = (m) => `https://api.telegram.org/bot${token}/${m}`;

async function main() {
  if (process.argv.includes('--delete')) {
    const r = await fetch(api('deleteWebhook'), { method: 'POST' });
    console.log('deleteWebhook:', await r.json());
    return;
  }
  if (!base) {
    console.error('Defina PUBLIC_URL (ex.: https://seu-app.vercel.app).');
    process.exit(1);
  }
  const url = `${base}/webhook/telegram`;
  const body = { url, allowed_updates: ['message', 'channel_post'] };
  if (secret) body.secret_token = secret;

  const r = await fetch(api('setWebhook'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  console.log('setWebhook ->', url);
  console.log(await r.json());

  const info = await (await fetch(api('getWebhookInfo'))).json();
  console.log('getWebhookInfo:', info.result);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
