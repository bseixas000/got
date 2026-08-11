// Carrega variaveis de ambiente do .env e expoe a configuracao da aplicacao.
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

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
  // Segredo para assinar o token de login. Cai para ADMIN_PASSWORD se nao definido.
  authSecret: process.env.AUTH_SECRET || process.env.ADMIN_PASSWORD || 'dev-secret',
  // Protege o endpoint de cron (o Vercel envia no header Authorization).
  cronSecret: process.env.CRON_SECRET || '',
  // Verdadeiro quando rodando no Vercel (serverless).
  isServerless: Boolean(process.env.VERCEL),

  // "backlog" = tudo entra para revisao | "auto" = publica se o parser tiver confianca
  ingestMode: (process.env.INGEST_MODE || 'backlog').toLowerCase() === 'auto' ? 'auto' : 'backlog',

  currency: process.env.CURRENCY || 'BRL',
  locale: process.env.LOCALE || 'pt-BR',

  // Janela de reserva (horas) antes da liberacao automatica.
  reserveHours: Math.max(1, Number(process.env.RESERVE_HOURS) || 8),

  // Empresa (agrupador interno) atribuida a anuncios vindos de bot/e-mail.
  // Vazio = anuncios de ingestao entram sem empresa; o operador ajusta na revisao.
  defaultCompanyCode: (process.env.DEFAULT_COMPANY_CODE || '').trim(),

  dataDir: DATA_DIR,
  dbFile: path.join(DATA_DIR, 'db.json'),
  uploadsDir: path.join(DATA_DIR, 'uploads'),
  publicDir: path.join(ROOT, 'public'),

  // Supabase (Postgres + Storage). Ativo apenas quando url + service key existem.
  supabase: {
    url: process.env.SUPABASE_URL || '',
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    bucket: process.env.SUPABASE_BUCKET || 'ad-images',
    get enabled() {
      return Boolean(this.url && this.serviceKey);
    },
  },

  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    allowedIds: list(process.env.TELEGRAM_ALLOWED_IDS),
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
    // "polling" (local) ou "webhook" (Vercel). Padrao depende do ambiente.
    mode: (process.env.TELEGRAM_MODE || (process.env.VERCEL ? 'webhook' : 'polling')).toLowerCase(),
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

  // Extracao por IA via OpenRouter (compativel com a API da OpenAI).
  // Quando ativa, e usada no lugar do parser por regex para ler titulo/preco/
  // descricao da legenda/e-mail (e da propria imagem, se tiver URL publica).
  // Cai no regex automaticamente se falhar ou nao estiver configurada.
  ai: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
    baseUrl: (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
    vision: bool(process.env.OPENROUTER_VISION, true),
    appName: process.env.OPENROUTER_APP_NAME || 'Marketplace de Anuncios',
    get enabled() {
      return Boolean(this.apiKey);
    },
  },

  // Analytics: os dados primarios (visitas/sessoes/visualizacoes) sao coletados
  // pelo proprio app. Opcionalmente, um ID do Google Analytics 4 (G-XXXX) faz o
  // catalogo injetar o gtag — os relatorios do GA ficam no painel do Google.
  analytics: {
    gaId: process.env.GA_MEASUREMENT_ID || '',
  },

  // Pix estatico (BR Code) para o botao Reservar. Parametrizado por ambiente.
  pix: {
    key: process.env.PIX_KEY || '+5541999401607',
    merchantName: process.env.PIX_MERCHANT_NAME || '',
    merchantCity: process.env.PIX_MERCHANT_CITY || '',
    description: process.env.PIX_DESCRIPTION || '',
    get enabled() {
      return Boolean(this.key && this.merchantName && this.merchantCity);
    },
  },

  // Envio de e-mail (SMTP) para mandar o QR/copia-e-cola ao comprador.
  // SMTP_USER/PASSWORD caem para as credenciais do IMAP se vazias.
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 465,
    user: process.env.SMTP_USER || process.env.IMAP_USER || '',
    password: process.env.SMTP_PASSWORD || process.env.IMAP_PASSWORD || '',
    from: process.env.MAIL_FROM || process.env.SMTP_USER || process.env.IMAP_USER || '',
    get secure() {
      return this.port === 465;
    },
    get enabled() {
      return Boolean(this.user && this.password);
    },
  },
};

// Monta uma URL absoluta para um caminho relativo (ex.: uploads/x.jpg).
// URLs ja absolutas (as do Supabase Storage) passam direto.
export function absoluteUrl(relPath) {
  const p = String(relPath || '');
  if (/^https?:\/\//i.test(p)) return p;
  const clean = p.replace(/^\//, '');
  return config.publicUrl ? `${config.publicUrl}/${clean}` : `/${clean}`;
}
