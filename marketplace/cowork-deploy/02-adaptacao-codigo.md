# 02 — Adaptação do código (Vercel + Supabase)

Todos os arquivos abaixo vêm **prontos para colar**. A estratégia é **não quebrar o modo local**:
os arquivos novos só entram em ação quando `SUPABASE_URL` está definido. Sem ele, tudo continua
usando o arquivo JSON e o disco, como hoje.

> Aplique na ordem. No fim há um resumo do que foi criado/alterado.

---

## 2.1 Dependência nova

```bash
cd marketplace
npm install @supabase/supabase-js
```

---

## 2.2 `server/config.js` — adicionar bloco Supabase + webhook

Adicione dentro do objeto `config = { ... }` (perto dos outros blocos):

```js
  supabase: {
    url: process.env.SUPABASE_URL || '',
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    bucket: process.env.SUPABASE_BUCKET || 'ad-images',
    get enabled() {
      return Boolean(this.url && this.serviceKey);
    },
  },

  authSecret: process.env.AUTH_SECRET || process.env.ADMIN_PASSWORD || 'dev-secret',
  cronSecret: process.env.CRON_SECRET || '',
  isServerless: Boolean(process.env.VERCEL),
```

E **dentro do bloco `telegram`**, acrescente o segredo do webhook:

```js
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
    mode: (process.env.TELEGRAM_MODE || (process.env.VERCEL ? 'webhook' : 'polling')).toLowerCase(),
```

Por fim, troque a função `absoluteUrl` para **deixar passar URLs já absolutas** (as do Supabase):

```js
export function absoluteUrl(relPath) {
  const p = String(relPath || '');
  if (/^https?:\/\//i.test(p)) return p;            // já é URL pública (Supabase Storage)
  const clean = p.replace(/^\//, '');
  return config.publicUrl ? `${config.publicUrl}/${clean}` : `/${clean}`;
}
```

---

## 2.3 `server/lib/supabase.js` — cliente único (NOVO)

```js
// Cliente Supabase (service role) — usado apenas no servidor.
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

export const supabase = config.supabase.enabled
  ? createClient(config.supabase.url, config.supabase.serviceKey, {
      auth: { persistSession: false },
    })
  : null;
```

---

## 2.4 `server/lib/images.js` — SUBSTITUIR pelo conteúdo abaixo

Branch automático: se o Supabase estiver ligado, sobe para o Storage; senão, grava em disco
(igual hoje). As demais integrações (Telegram, e-mail) não precisam mudar nada — continuam
chamando `saveBuffer`/`saveFromUrl`.

```js
// Salva imagens no Supabase Storage (quando configurado) ou no disco local.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { supabase } from './supabase.js';

const EXT_BY_MIME = {
  'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png',
  'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic',
};
function extFrom(mime, name = '') {
  if (mime && EXT_BY_MIME[mime.toLowerCase()]) return EXT_BY_MIME[mime.toLowerCase()];
  const ext = path.extname(name || '').toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic'].includes(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  return '.jpg';
}
const randomName = (ext) => crypto.randomBytes(8).toString('hex') + Date.now().toString(36) + ext;

export async function saveBuffer(buffer, { mime, name } = {}) {
  const ext = extFrom(mime, name);
  const filename = randomName(ext);
  if (supabase) {
    const { error } = await supabase.storage
      .from(config.supabase.bucket)
      .upload(filename, buffer, { contentType: mime || 'image/jpeg', upsert: false });
    if (error) throw new Error('upload Supabase: ' + error.message);
    const { data } = supabase.storage.from(config.supabase.bucket).getPublicUrl(filename);
    return data.publicUrl; // URL absoluta
  }
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(config.uploadsDir, filename), buffer);
  return `uploads/${filename}`;
}

export async function saveFromUrl(url, { mime } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download falhou (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return saveBuffer(buf, { mime: mime || res.headers.get('content-type') || 'image/jpeg' });
}

export async function removeImages(images = []) {
  if (supabase) {
    const keys = images
      .filter(Boolean)
      .map((u) => u.split(`/${config.supabase.bucket}/`)[1])
      .filter(Boolean);
    if (keys.length) await supabase.storage.from(config.supabase.bucket).remove(keys);
    return;
  }
  for (const rel of images) {
    if (!rel || !rel.startsWith('uploads/')) continue;
    try { fs.rmSync(path.join(config.dataDir, rel), { force: true }); } catch {}
  }
}
```

> ⚠️ Como `saveBuffer`/`saveFromUrl`/`removeImages` agora são **async**, garanta que quem chama
> use `await`. Nos arquivos `ingest/telegram.js` e `ingest/email.js` as chamadas já estão dentro
> de funções `async` — só adicione `await` na frente de `saveBuffer(...)`/`saveFromUrl(...)`.
> Em `routes/admin.js`, veja a seção 2.8.

---

## 2.5 `server/db.supabase.js` — adaptador Postgres (NOVO)

Espelha as mesmas funções de `server/db.js`, mas em Postgres. Retorna objetos no mesmo formato
que os routes já esperam (camelCase).

```js
// Persistência no Supabase Postgres (mesma interface de server/db.js, porém async).
import { config } from './config.js';
import { supabase } from './lib/supabase.js';

const TABLE = 'ads';

const rowToAd = (r) =>
  r && {
    id: r.id,
    title: r.title,
    price: r.price === null || r.price === undefined ? null : Number(r.price),
    priceText: r.price_text || '',
    currency: r.currency || config.currency,
    description: r.description || '',
    category: r.category || null,
    contact: r.contact || null,
    images: Array.isArray(r.images) ? r.images : [],
    status: r.status,
    source: r.source,
    sourceMeta: r.source_meta || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    publishedAt: r.published_at,
  };

export async function listAds({ status, search, category, source, sort = 'recent' } = {}) {
  let q = supabase.from(TABLE).select('*');
  if (status) Array.isArray(status) ? (q = q.in('status', status)) : (q = q.eq('status', status));
  if (source) q = q.eq('source', source);
  if (category) q = q.ilike('category', category);
  if (search) q = q.or(`title.ilike.%${search}%,description.ilike.%${search}%,category.ilike.%${search}%`);
  switch (sort) {
    case 'price_asc': q = q.order('price', { ascending: true, nullsFirst: false }); break;
    case 'price_desc': q = q.order('price', { ascending: false, nullsFirst: false }); break;
    case 'oldest': q = q.order('created_at', { ascending: true }); break;
    default: q = q.order('created_at', { ascending: false });
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data || []).map(rowToAd);
}

export async function getAd(id) {
  const { data, error } = await supabase.from(TABLE).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return rowToAd(data);
}

export async function createAd(data = {}) {
  const row = {
    title: data.title?.trim() || 'Anuncio sem titulo',
    price: typeof data.price === 'number' && !Number.isNaN(data.price) ? data.price : null,
    price_text: data.priceText || (typeof data.price === 'number' ? String(data.price) : ''),
    currency: data.currency || config.currency,
    description: data.description?.trim() || '',
    category: data.category?.trim() || null,
    contact: data.contact?.trim() || null,
    images: Array.isArray(data.images) ? data.images.filter(Boolean) : [],
    status: data.status || 'backlog',
    source: data.source || 'manual',
    source_meta: data.sourceMeta || null,
    published_at: data.status === 'published' ? new Date().toISOString() : null,
  };
  const { data: created, error } = await supabase.from(TABLE).insert(row).select().single();
  if (error) throw new Error(error.message);
  return rowToAd(created);
}

export async function updateAd(id, patch = {}) {
  const current = await getAd(id);
  if (!current) return null;
  const map = {
    title: 'title', price: 'price', priceText: 'price_text', currency: 'currency',
    description: 'description', category: 'category', contact: 'contact',
    images: 'images', status: 'status',
  };
  const row = {};
  for (const [k, col] of Object.entries(map)) if (k in patch) row[col] = patch[k];
  if (patch.status === 'published' && !current.publishedAt) row.published_at = new Date().toISOString();
  const { data, error } = await supabase.from(TABLE).update(row).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return rowToAd(data);
}

export async function deleteAd(id) {
  const { data, error } = await supabase.from(TABLE).delete().eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.message);
  return rowToAd(data);
}

export async function addImages(id, relPaths = []) {
  const ad = await getAd(id);
  if (!ad) return null;
  const images = [...ad.images, ...relPaths.filter(Boolean)];
  return updateAd(id, { images });
}

export async function stats() {
  const { data, error } = await supabase.from(TABLE).select('status');
  if (error) throw new Error(error.message);
  const by = (s) => data.filter((r) => r.status === s).length;
  return { total: data.length, backlog: by('backlog'), published: by('published'), rejected: by('rejected'), archived: by('archived') };
}

export async function categories() {
  const { data, error } = await supabase.from(TABLE).select('category').eq('status', 'published').not('category', 'is', null);
  if (error) throw new Error(error.message);
  return [...new Set(data.map((r) => r.category))].sort((a, b) => a.localeCompare(b));
}
```

---

## 2.6 `server/store.js` — seletor de backend (NOVO)

Escolhe o adaptador certo em tempo de carga. É este módulo que os routes vão importar.

```js
// Seleciona o backend de dados: Supabase (se configurado) ou arquivo JSON.
import { config } from './config.js';

const impl = config.supabase.enabled
  ? await import('./db.supabase.js')
  : await import('./db.js');

export const listAds = impl.listAds;
export const getAd = impl.getAd;
export const createAd = impl.createAd;
export const updateAd = impl.updateAd;
export const deleteAd = impl.deleteAd;
export const addImages = impl.addImages;
export const stats = impl.stats;
export const categories = impl.categories;
```

**Nos routes**, troque o import e adicione `await`:

- `server/routes/ads.js` e `server/routes/admin.js`: mude
  `import * as store from '../db.js';` → `import * as store from '../store.js';`
- Coloque `await` na frente de **toda** chamada `store.xxx(...)` e torne os handlers `async`.
  Exemplo em `ads.js`:

```js
router.get('/ads', async (req, res) => {
  const { search, category, sort } = req.query;
  const ads = await store.listAds({ status: 'published', search, category, sort });
  res.json({ ads: ads.map(publicView), count: ads.length });
});
```

> Como o adaptador JSON é síncrono, `await` sobre ele também funciona — então o modo local
> continua igual.

---

## 2.7 `server/middleware/auth.js` — SUBSTITUIR (token assinado, sem estado)

Serverless não compartilha memória entre invocações, então o `Set` de tokens não serve.
Trocamos por um token assinado com HMAC (nenhuma dependência nova).

```js
// Autenticacao do painel via token assinado (HMAC) — funciona em serverless.
import crypto from 'node:crypto';
import { config } from '../config.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const TTL_MS = 1000 * 60 * 60 * 12; // 12h

function safeEqual(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
function sign(payloadB64) {
  return crypto.createHmac('sha256', config.authSecret).update(payloadB64).digest('base64url');
}

export function login(password) {
  if (!safeEqual(password || '', config.adminPassword)) return null;
  const payload = b64u(JSON.stringify({ exp: Date.now() + TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

export function logout() { /* token sem estado: expira sozinho */ }

function valid(token) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!safeEqual(sig, sign(payload))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof exp === 'number' && Date.now() < exp;
  } catch { return false; }
}

export function requireAdmin(req, res, next) {
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (m && valid(m[1])) return next();
  return res.status(401).json({ error: 'Nao autorizado. Faca login novamente.' });
}
```

> Em `routes/admin.js`, a rota de `logout` chama `logout(token)` — pode deixar como está
> (a função virou no-op). O frontend continua igual.

---

## 2.8 `server/routes/admin.js` — upload via memória (não disco)

No Vercel o disco é efêmero: o `multer.diskStorage` não persiste. Troque por `memoryStorage`
e suba os buffers pelo `saveBuffer` (que já decide entre Supabase e disco).

**Substitua** o bloco do multer:

```js
import multer from 'multer';
import { saveBuffer } from '../lib/images.js';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});

// helper: sobe todos os arquivos recebidos e devolve as URLs/paths
async function persistUploads(files = []) {
  return Promise.all(files.map((f) => saveBuffer(f.buffer, { mime: f.mimetype, name: f.originalname })));
}
```

E nos handlers que usavam `req.files.map(f => 'uploads/'+f.filename)`, passe a usar:

```js
// criar anúncio
router.post('/ads', upload.array('images', 12), async (req, res) => {
  const images = await persistUploads(req.files);
  // ...resto igual, mas com await store.createAd(...)
});

// adicionar imagens
router.post('/ads/:id/images', upload.array('images', 12), async (req, res) => {
  const images = await persistUploads(req.files);
  const ad = await store.addImages(req.params.id, images);
  if (!ad) return res.status(404).json({ error: 'Nao encontrado' });
  res.json(adminView(ad));
});
```

Lembre de tornar `async` e usar `await store.*` em todos os handlers deste arquivo, e trocar
`removeImages(...)` por `await removeImages(...)`.

---

## 2.9 Separar `app` do `listen` (para servir em serverless)

### `server/app.js` (NOVO) — cria e exporta o Express (sem `listen`, sem pollers)

Copie **todo o conteúdo do atual `server/index.js`**, mas:
- **remova** o `app.listen(...)` do final e o que estiver dentro dele (logs + `startTelegram()`/`startEmail()`);
- ao final, exporte: `export default app;`
- monte também as rotas de webhook e cron novas:

```js
import { telegramWebhook } from './routes/telegram-webhook.js';
import { cronRouter } from './routes/cron.js';
// ...depois dos outros app.use(...):
app.use('/webhook/telegram', telegramWebhook);
app.use('/api/cron', cronRouter);
export default app;
```

### `server/index.js` (para rodar LOCAL) — passa a importar o app e ligar os pollers

```js
import app from './app.js';
import { config } from './config.js';
import { startTelegram } from './ingest/telegram.js';
import { startEmail } from './ingest/email.js';

app.listen(config.port, () => {
  console.log(`Catalogo: http://localhost:${config.port}/  |  Admin: /admin`);
  if (config.telegram.mode === 'polling') startTelegram(); // webhook no Vercel
  startEmail();                                            // cron no Vercel
});
```

### `api/index.js` (NOVO) — ponto de entrada do Vercel

```js
import app from '../server/app.js';
export default app;
```

---

## 2.10 Telegram por **webhook** — `server/routes/telegram-webhook.js` (NOVO)

Processa **uma** atualização por requisição (sem loop). Reaproveita o parser/ingest.

> 📎 **Trecho ilustrativo — a versão final já está commitada** em
> `server/routes/telegram-webhook.js`. Diferença importante: em serverless o trabalho
> assíncrono (download da imagem + insert) precisa terminar **antes** de responder `200`,
> pois o Vercel congela a função ao enviar a resposta. O código real faz
> `await handleUpdate(...)` e só então `res.sendStatus(200)` (o mesmo vale para o webhook do
> WhatsApp). Use o arquivo do repositório como fonte da verdade.

```js
import { Router } from 'express';
import { config } from '../config.js';
import { saveFromUrl } from '../lib/images.js';
import { ingestAd } from '../ingest/create.js';
import * as store from '../store.js';

export const telegramWebhook = Router();
const FILE = (p) => `https://api.telegram.org/file/bot${config.telegram.token}/${p}`;
const api = (m) => `https://api.telegram.org/bot${config.telegram.token}/${m}`;

async function tg(method, body) {
  const r = await fetch(api(method), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return (await r.json()).result;
}
async function reply(chatId, text) { try { await tg('sendMessage', { chat_id: chatId, text }); } catch {} }

async function downloadBest(photo) {
  const best = photo[photo.length - 1];
  const f = await tg('getFile', { file_id: best.file_id });
  return saveFromUrl(FILE(f.file_path), { mime: 'image/jpeg' });
}

telegramWebhook.post('/', async (req, res) => {
  // Verificacao do segredo (setado no setWebhook)
  if (config.telegram.webhookSecret &&
      req.headers['x-telegram-bot-api-secret-token'] !== config.telegram.webhookSecret) {
    return res.sendStatus(401);
  }
  res.sendStatus(200); // responde rapido; processa depois

  try {
    const msg = req.body?.message || req.body?.channel_post;
    if (!msg) return;
    const chatId = msg.chat.id;
    const from = msg.from;

    // Restricao opcional de remetentes
    if (config.telegram.allowedIds.length && !config.telegram.allowedIds.includes(String(from?.id))) {
      return reply(chatId, 'Voce nao tem permissao para enviar anuncios.');
    }
    if (msg.text?.startsWith('/')) {
      return reply(chatId, 'Envie a foto do produto com a legenda: Titulo / descricao / R$ preco.');
    }
    if (!msg.photo?.length) return reply(chatId, 'Envie ao menos uma foto com a legenda.');

    const imagePath = await downloadBest(msg.photo);

    // ALBUNS: no modo webhook nao ha timer em memoria. Se a mensagem faz parte de um
    // album (media_group_id) e ja existe um anuncio recente com esse grupo, anexamos a foto.
    if (msg.media_group_id) {
      const recent = await store.listAds({ source: 'telegram', sort: 'recent' });
      const same = recent.find(
        (a) => a.sourceMeta?.mediaGroupId === msg.media_group_id &&
               Date.now() - new Date(a.createdAt).getTime() < 60_000
      );
      if (same) { await store.addImages(same.id, [imagePath]); return; }
    }

    const { ad, autoPublished } = ingestAd({
      text: msg.caption || '',
      imagePaths: [imagePath],
      source: 'telegram',
      sourceMeta: { chatId, userId: from?.id, username: from?.username, mediaGroupId: msg.media_group_id || null },
      contact: from?.username ? `@${from.username} (Telegram)` : null,
    });
    await reply(chatId, `Recebido: "${ad.title}" — ${autoPublished ? 'publicado' : 'em revisao'}.`);
  } catch (e) { console.error('[telegram-webhook]', e.message); }
});
```

> Como `ingestAd` chama `store.createAd` (agora async no Supabase), torne `ingestAd` `async`
> em `server/ingest/create.js` (adicione `async` e `await store.createAd(...)`), e use
> `await ingestAd(...)` aqui. Faça o mesmo ajuste em `ingest/email.js` e `ingest/whatsapp.js`.

**Registrar o webhook** (uma vez, após o deploy) — use o script pronto
[`scripts/set-telegram-webhook.mjs`](./scripts/set-telegram-webhook.mjs):

```bash
TELEGRAM_BOT_TOKEN=xxx PUBLIC_URL=https://SEU-APP.vercel.app \
TELEGRAM_WEBHOOK_SECRET=algum-segredo \
node cowork-deploy/scripts/set-telegram-webhook.mjs
```

---

## 2.11 E-mail por **Vercel Cron** — `server/routes/cron.js` (NOVO)

```js
import { Router } from 'express';
import { config } from '../config.js';
import { pollOnce } from '../ingest/email.js';

export const cronRouter = Router();

cronRouter.get('/email-poll', async (req, res) => {
  // O Vercel Cron envia Authorization: Bearer <CRON_SECRET>
  if (config.cronSecret) {
    const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
    if (!m || m[1] !== config.cronSecret) return res.sendStatus(401);
  }
  try {
    const n = await pollOnce();
    res.json({ ok: true, processed: n });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});
```

Em `server/ingest/email.js`, **extraia** a lógica de checar/baixar mensagens para uma função
exportada `pollOnce()` que **conecta, processa os não lidos e desconecta** (uma passada), e
retorna quantas mensagens processou. O `startEmail()` local pode chamar `pollOnce()` num
`setInterval`; no Vercel, quem chama é o cron.

> **Plano:** cron de minutos exige Vercel **Pro**. No **Hobby**, use inbound-email por webhook
> (ex.: [Resend Inbound](https://resend.com/) ou SendGrid Inbound Parse) apontando para uma
> rota `/webhook/email` que recebe o e-mail via POST — o mesmo `ingestAd` é reaproveitado.

---

## 2.12 WhatsApp

Já é **webhook** (`server/ingest/whatsapp.js`) — compatível com serverless. Só garanta que o
router está montado em `server/app.js` (`app.use('/webhook/whatsapp', whatsappRouter)`), o que
já é o caso, e ajuste as chamadas para `await` (Storage/DB async).

---

## Resumo dos arquivos

| Arquivo | Ação |
|---|---|
| `server/config.js` | editar (bloco supabase, authSecret, cronSecret, telegram.webhookSecret/mode, absoluteUrl) |
| `server/lib/supabase.js` | **novo** |
| `server/lib/images.js` | substituir (branch Supabase/disco, async) |
| `server/db.supabase.js` | **novo** |
| `server/store.js` | **novo** (seletor) |
| `server/routes/ads.js` | editar (import store + await) |
| `server/routes/admin.js` | editar (import store + await, multer memoryStorage) |
| `server/middleware/auth.js` | substituir (token assinado) |
| `server/ingest/create.js` | editar (async + await store.createAd) |
| `server/ingest/email.js` | editar (exportar `pollOnce()`) |
| `server/routes/telegram-webhook.js` | **novo** |
| `server/routes/cron.js` | **novo** |
| `server/app.js` | **novo** (export do app) |
| `server/index.js` | editar (import app + pollers locais) |
| `api/index.js` | **novo** (entrada Vercel) |
| `vercel.json` | **novo** (ver 03) |

➡️ Próximo: [`03-vercel.md`](./03-vercel.md)
