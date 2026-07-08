// Carrega variaveis de ambiente do .env e expoe a configuracao da aplicacao.
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const bool = (v, def = false) => {
  if (v === undefined || v === '') return def;
  return /^(1|true|yes|sim|on)$/i.test(String(v).trim());
};
const list = (v) =>
  (v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  root: ROOT,
  port: Number(process.env.PORT) || 3000,
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),

  adminPassword: process.env.ADMIN_PASSWORD || 'troque-esta-senha',

  // "backlog" = tudo entra para revisao | "auto" = publica se o parser tiver confianca
  ingestMode: (process.env.INGEST_MODE || 'backlog').toLowerCase() === 'auto' ? 'auto' : 'backlog',

  currency: process.env.CURRENCY || 'BRL',
  locale: process.env.LOCALE || 'pt-BR',

  dataDir: path.join(ROOT, 'data'),
  dbFile: path.join(ROOT, 'data', 'db.json'),
  uploadsDir: path.join(ROOT, 'data', 'uploads'),
  publicDir: path.join(ROOT, 'public'),

  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    allowedIds: list(process.env.TELEGRAM_ALLOWED_IDS),
    get enabled() {
      return Boolean(this.token);
    },
  },

  email: {
    host: process.env.IMAP_HOST || '',
    port: Number(process.env.IMAP_PORT) || 993,
    user: process.env.IMAP_USER || '',
    password: process.env.IMAP_PASSWORD || '',
    tls: bool(process.env.IMAP_TLS, true),
    pollSeconds: Math.max(15, Number(process.env.IMAP_POLL_SECONDS) || 60),
    allowedSenders: list(process.env.EMAIL_ALLOWED_SENDERS).map((s) => s.toLowerCase()),
    get enabled() {
      return Boolean(this.host && this.user && this.password);
    },
  },

  whatsapp: {
    enabled: bool(process.env.WHATSAPP_ENABLED, false),
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
    token: process.env.WHATSAPP_TOKEN || '',
    phoneId: process.env.WHATSAPP_PHONE_ID || '',
  },
};

// Monta uma URL absoluta para um caminho relativo (ex.: uploads/x.jpg), quando PUBLIC_URL existe.
export function absoluteUrl(relPath) {
  const clean = String(relPath || '').replace(/^\//, '');
  return config.publicUrl ? `${config.publicUrl}/${clean}` : `/${clean}`;
}
