# Mensagem para colar no Claude Cowork

Copie o texto abaixo (do bloco) e cole como a **primeira mensagem** no Claude Cowork, com este
repositório aberto. Ele contém a tarefa e aponta para o pacote de instruções.

---

```text
Tarefa: fazer o deploy da plataforma de anúncios que está na pasta `marketplace/`
(branch claude/marketplace-admin-automation-w2vaxc) usando Vercel (hospedagem +
funções serverless) e Supabase (Postgres + Storage).

IMPORTANTE: TODO o código já está pronto e commitado neste repositório (adaptador
Supabase, Storage de imagens, auth sem estado, webhook do Telegram, cron de e-mail,
extração por IA via OpenRouter, api/index.js, vercel.json). NÃO reescreva código.
Este é um trabalho de INFRA/DEPLOY. O documento 02 é só referência.

Faça, na ordem:
  1. Leia marketplace/cowork-deploy/README.md (arquitetura) e me diga o plano.
  2. Supabase (marketplace/cowork-deploy/01-supabase.md):
     - crie o projeto; no SQL Editor rode marketplace/cowork-deploy/schema.sql;
     - crie um bucket de Storage PÚBLICO chamado "ad-images";
     - colete SUPABASE_URL e a chave service_role.
  3. Vercel (marketplace/cowork-deploy/03-vercel.md):
     - importe o repo; defina Root Directory = "marketplace" (CRÍTICO, o app está na subpasta);
     - Framework Preset = Other; sem build command;
     - configure as Environment Variables (ver marketplace/cowork-deploy/.env.vercel.example):
         OBRIGATÓRIAS: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_PASSWORD, AUTH_SECRET
         RECOMENDADAS: SUPABASE_BUCKET=ad-images, INGEST_MODE=backlog
         OPCIONAIS: TELEGRAM_BOT_TOKEN + TELEGRAM_WEBHOOK_SECRET + TELEGRAM_MODE=webhook,
                    IMAP_* + CRON_SECRET, OPENROUTER_API_KEY (+OPENROUTER_MODEL) p/ extração por IA,
                    WHATSAPP_*;
       (gere segredos com: openssl rand -hex 32)
     - faça o deploy; depois preencha PUBLIC_URL com a URL final e faça redeploy.
  4. Se usar Telegram: rode marketplace/cowork-deploy/scripts/set-telegram-webhook.mjs
     para registrar o webhook (instruções no 03-vercel.md).
  5. Rode o marketplace/cowork-deploy/04-checklist.md (testes de fumaça).

Regras:
- NUNCA exponha a chave service_role do Supabase no frontend/bundle; ela só entra nas
  Environment Variables do Vercel (funções serverless).
- Pause e me peça ação sempre que precisar de algo meu: criar/logar conta Supabase ou
  Vercel, colar uma chave, escolher nome do projeto, ou aprovar custo (ex.: plano Pro do
  Vercel para cron de minuto; sem Pro, use o cron diário ou pule o e-mail por enquanto).
- Não precisa alterar código. Se algo no deploy exigir um ajuste de código, me avise antes.
- Ao final, me entregue: a URL do catálogo (/), a URL do painel (/admin) e a senha usada,
  e um resumo do que foi configurado (backend, canais ativos, IA on/off).

Comece lendo marketplace/cowork-deploy/README.md e me apresente o plano antes de executar.
```

---

## Dica

Se você já tiver contas no Vercel e no Supabase conectadas ao Cowork (via conectores/CLI),
diga isso na mensagem — assim o agente pula a parte de criação manual e vai direto ao deploy.
