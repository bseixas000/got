# 03 — Deploy no Vercel

Pré-requisitos: passos 01 e 02 concluídos (Supabase pronto e código adaptado, com
`api/index.js`, `server/app.js` e `vercel.json` no lugar).

> Copie o `cowork-deploy/vercel.json` para **`marketplace/vercel.json`** (raiz do projeto que
> será publicado) antes de subir.

## 3.1 Importar o projeto

**Pelo painel (mais simples):**

1. <https://vercel.com/new> → importe este repositório do GitHub.
2. Em **Root Directory**, selecione **`marketplace`** (⚠️ importante — o app está numa subpasta).
3. Framework Preset: **Other**. Build Command: deixe vazio. Output: deixe vazio
   (o `public/` é servido como estático e o `api/` como função).

**Ou pela CLI:**

```bash
npm i -g vercel
cd marketplace
vercel link          # associa a um projeto
# defina Root Directory = . (voce ja esta em marketplace/)
```

## 3.2 Variáveis de ambiente

Em **Project → Settings → Environment Variables**, adicione as variáveis de
[`.env.vercel.example`](./.env.vercel.example) (ambiente **Production** e **Preview**):

- Obrigatórias: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, `AUTH_SECRET`.
- `SUPABASE_BUCKET=ad-images` (se usou outro nome, ajuste).
- Telegram/E-mail/WhatsApp: só as que for usar.
- `CRON_SECRET`: defina se for usar o cron de e-mail.

> Gere segredos fortes, por ex.: `openssl rand -hex 32` para `AUTH_SECRET`, `CRON_SECRET` e
> `TELEGRAM_WEBHOOK_SECRET`.

## 3.3 Primeiro deploy

- Painel: clique **Deploy**. CLI: `vercel --prod`.
- Ao terminar, copie a URL final (ex.: `https://seu-app.vercel.app`).
- **Volte nas Environment Variables** e defina `PUBLIC_URL` com essa URL. Faça **redeploy**
  para valer (Deployments → ⋯ → Redeploy).

## 3.4 Ativar o webhook do Telegram

Depois que `PUBLIC_URL` estiver setado:

```bash
TELEGRAM_BOT_TOKEN=xxxxx \
PUBLIC_URL=https://seu-app.vercel.app \
TELEGRAM_WEBHOOK_SECRET=o-mesmo-valor-do-env \
node cowork-deploy/scripts/set-telegram-webhook.mjs
```

O script mostra `getWebhookInfo` no fim — confirme que `url` aponta para
`https://seu-app.vercel.app/webhook/telegram` e que não há erro pendente.

## 3.5 Cron de e-mail (opcional)

O `vercel.json` já declara o cron `*/5 * * * *` para `/api/cron/email-poll`.

- Requer **plano Pro** para intervalos de minutos (no Hobby o mínimo é diário).
- O Vercel injeta `Authorization: Bearer $CRON_SECRET` — por isso defina `CRON_SECRET`.
- Confira em **Project → Settings → Cron Jobs** se o job aparece após o deploy de produção.
- Alternativa sem plano Pro: inbound-email por webhook (Resend/SendGrid), ver seção 2.11.

## 3.6 (Opcional) Migrar dados locais

Se quiser levar o `data/db.json` local para o Supabase:

```bash
cd marketplace
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
node cowork-deploy/scripts/migrate-json-to-supabase.mjs
```

➡️ Próximo: [`04-checklist.md`](./04-checklist.md)
