# 📦 Pacote de Deploy — Vercel + Supabase (para o Claude Cowork)

Este pacote é um **briefing pronto para o Claude Cowork** executar o deploy da plataforma
de anúncios (`marketplace/`) usando **Vercel** (hospedagem + funções serverless) e
**Supabase** (banco Postgres + Storage de imagens).

> **Como usar:** abra o Claude Cowork **neste repositório** e cole a mensagem que está em
> [`PROMPT-COWORK.md`](./PROMPT-COWORK.md). O agente vai seguir os documentos deste pacote,
> na ordem, e pausar nos pontos que exigem uma ação sua (criar conta, colar chave, etc.).

> ✅ **As mudanças de código já foram aplicadas neste repositório** (adaptador Supabase,
> Storage, auth sem estado, webhook do Telegram, cron de e-mail, `api/index.js`, `vercel.json`
> — tudo commitado e testado no modo local). Portanto o Cowork **não precisa reaplicar o
> documento `02-adaptacao-codigo.md`** — ele fica como referência do que mudou. O trabalho do
> Cowork é só **01 (Supabase) + 03 (Vercel) + 04 (checklist)**.

---

## Por que não é só "subir a pasta"

A versão atual roda como **um servidor Express que fica ligado** e usa:

- **Arquivo JSON** (`data/db.json`) como banco → não persiste no Vercel (disco efêmero).
- **Disco local** (`data/uploads/`) para imagens → idem.
- **Telegram por long-polling** e **e-mail por IMAP contínuo** → precisam de um processo vivo,
  que o Vercel (serverless, sem processo permanente) não oferece.

Por isso, subir no Vercel + Supabase envolve **4 adaptações**. Todas estão documentadas aqui,
com o código pronto para colar.

| # | O que muda | De (local) | Para (Vercel + Supabase) |
|---|---|---|---|
| 1 | Banco de dados | `server/db.js` (arquivo JSON) | Tabela `ads` no **Supabase Postgres** |
| 2 | Imagens | `data/uploads/` no disco | Bucket `ad-images` no **Supabase Storage** |
| 3 | API | `app.listen()` Express | Mesma app Express **exportada como função** (`api/index.js`) |
| 4 | Ingestão | Telegram long-polling + IMAP loop | **Webhook** do Telegram + **Vercel Cron** para e-mail |
| 5 | Login admin | token em memória (`Set`) | **token assinado (HMAC)** — funciona sem estado |

---

## Arquitetura alvo

```
                              VERCEL (projeto, Root Directory = marketplace/)
                    ┌───────────────────────────────────────────────────────────┐
   Navegador ─────▶ │  public/  (estático: catálogo / e painel /admin)           │
                    │                                                            │
   Telegram  ─────▶ │  /webhook/telegram  ┐                                      │
   WhatsApp  ─────▶ │  /webhook/whatsapp  ├─▶  api/index.js  (Express serverless)│
   Vercel Cron ───▶ │  /api/cron/email    ┘            │                         │
                    └─────────────────────────────────┼─────────────────────────┘
                                                       │  @supabase/supabase-js
                                                       ▼
                                       SUPABASE ┌──────────────────────┐
                                                │  Postgres: tabela ads │
                                                │  Storage:  ad-images  │
                                                └──────────────────────┘
```

---

## Ordem de execução (índice)

Siga os documentos nesta ordem:

1. **[`01-supabase.md`](./01-supabase.md)** — criar projeto Supabase, rodar o schema (`schema.sql`)
   e criar o bucket de imagens. Coletar `SUPABASE_URL` e `SERVICE_ROLE_KEY`.
2. **[`02-adaptacao-codigo.md`](./02-adaptacao-codigo.md)** — 📎 *referência (JÁ APLICADO)*.
   Descreve as mudanças de código que já estão no repositório. Não precisa reaplicar; sirva-se
   dele só para entender/depurar o que mudou.
3. **[`03-vercel.md`](./03-vercel.md)** — subir no Vercel, configurar variáveis de ambiente,
   registrar o webhook do Telegram e o Vercel Cron.
4. **[`04-checklist.md`](./04-checklist.md)** — testes de fumaça e verificação final.

### Funcionalidades de negócio (já implementadas no código)
Estas specs documentam recursos que **já estão no código**. Para um banco que **já existe**,
rode as migrações em `migrations/` no SQL Editor do Supabase:

- **[`06-data-e-codigo-spec.md`](./06-data-e-codigo-spec.md)** — código `NNB-000001` + data de
  publicação. Migração: `migrations/06-codigo-e-venda.sql`.
- **[`05-reserva-pix-spec.md`](./05-reserva-pix-spec.md)** — botão Reservar com Pix (8h) +
  e-mail. Migração: `migrations/05-reservas.sql`. Novas variáveis: `PIX_*`, `RESERVE_HOURS`,
  `SMTP_*` (ver `.env.vercel.example`). Deps novas: `qrcode`, `nodemailer` (já no package.json).
- **[`07-painel-gestao-spec.md`](./07-painel-gestao-spec.md)** — painel em lista com filtros,
  vendidos/não vendidos, dias em catálogo e nº de reservas. Sem migração própria (usa 05 e 06).
- **[`08-telegram-completo-spec.md`](./08-telegram-completo-spec.md)** — o bot do Telegram só
  cria o anúncio quando estiver completo (foto + título + preço + descrição); até lá acumula
  num rascunho por chat. Migração: `migrations/08-telegram-drafts.sql`.
- **[`09-analytics-spec.md`](./09-analytics-spec.md)** — contador de visualizações por anúncio
  e aba 📊 Analytics no painel (visitas, sessões, visitantes, gráfico diário, top anúncios),
  com Google Analytics 4 opcional via `GA_MEASUREMENT_ID`. Migração:
  `migrations/09-analytics.sql`.
- **[`11-empresa-spec.md`](./11-empresa-spec.md)** — código de empresa (agrupador interno,
  admin-only): `002·NNB-000021` no painel, filtro e CSV; nunca aparece no catálogo público.
  Migração: `migrations/11-empresas.sql`. Env opcional: `DEFAULT_COMPANY_CODE`.
- **Financeiro e fechamento mensal** — razão de vendas, conciliações e relatórios gerais
  e por empresa. Migração: `migrations/12-financeiro.sql` (executar depois da 11).

Arquivos de apoio prontos para copiar:
- [`schema.sql`](./schema.sql) — estrutura base do banco. Depois, execute as migrações
  numeradas em `migrations/`, incluindo `12-financeiro.sql`.
- [`vercel.json`](./vercel.json) — rotas e cron do Vercel.
- [`.env.vercel.example`](./.env.vercel.example) — lista de variáveis de ambiente.

---

## Variáveis de ambiente (resumo)

Configuradas no **Vercel → Settings → Environment Variables** (ver `.env.vercel.example`):

| Variável | Obrigatória | Descrição |
|---|---|---|
| `SUPABASE_URL` | ✅ | URL do projeto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Chave **service_role** (só no servidor, nunca no cliente) |
| `SUPABASE_BUCKET` | — | Nome do bucket (padrão `ad-images`) |
| `ADMIN_PASSWORD` | ✅ | Senha do painel `/admin` |
| `AUTH_SECRET` | ✅ | Segredo p/ assinar o token de login (string aleatória longa) |
| `INGEST_MODE` | — | `backlog` (padrão) ou `auto` |
| `TELEGRAM_BOT_TOKEN` | — | Token do bot (ativa o webhook do Telegram) |
| `TELEGRAM_WEBHOOK_SECRET` | — | Segredo de verificação do webhook do Telegram |
| `IMAP_*` | — | Credenciais IMAP (usadas pelo Vercel Cron) |
| `CRON_SECRET` | — | Protege o endpoint de cron (o Vercel envia no header) |
| `WHATSAPP_*` | — | API oficial da Meta (opcional) |
| `PUBLIC_URL` | — | URL final do app (ex.: `https://meu-app.vercel.app`) |
| `PIX_KEY` | ✅ | Chave Pix dos lotes de conciliação (`+5541999401607`). |

---

## Observações importantes que o Cowork deve respeitar

- **Nunca** exponha `SUPABASE_SERVICE_ROLE_KEY` no frontend — ela só entra nas funções serverless.
- O **Vercel Cron** com intervalo de minutos exige plano **Pro**. No plano Hobby o cron roda no
  máximo 1x/dia — nesse caso, prefira o **inbound-email por webhook** (Resend/SendGrid/Postmark),
  descrito em `02-adaptacao-codigo.md`.
- Em modo **webhook**, o agrupamento de álbum do Telegram é feito pelo banco (não por timer em
  memória) — ver a seção "Álbuns" em `02-adaptacao-codigo.md`.
- Mantenha a versão local funcionando: as mudanças usam **arquivos novos** (`server/db.supabase.js`,
  etc.) selecionados por variável de ambiente, sem quebrar o `npm start` local.
