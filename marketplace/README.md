# Marketplace de Anúncios

Plataforma **simples** de catálogo/marketplace de anúncios com duas partes:

1. **Catálogo do cliente** (`/`) — vitrine pública: fotos, preço, descrição, busca e filtro por categoria.
2. **Painel do operador** (`/admin`) — revisa, edita, aprova/rejeita e cria anúncios.

O painel também possui um módulo financeiro para vincular itens a empresas, registrar
vendas, preparar conciliações de pagamento e emitir fechamentos mensais gerais ou por
empresa.

Além disso, o operador pode **enviar as imagens por Telegram ou e-mail** e o sistema
cria o anúncio automaticamente — por padrão num **backlog de revisão**, para o operador
conferir antes de publicar.

```
┌────────────┐   fotos+legenda   ┌──────────────────┐   revisa/aprova   ┌──────────────┐
│  Telegram  │ ────────────────▶ │                  │ ────────────────▶ │              │
│  E-mail    │ ────────────────▶ │  Backlog (fila)  │                   │   Catálogo   │
│  WhatsApp* │ ────────────────▶ │                  │ ◀── painel /admin │  (cliente)   │
└────────────┘                   └──────────────────┘                   └──────────────┘
```

## Como funciona

- **Backend** em Node.js + Express, sem dependências nativas.
- **Armazenamento** num único arquivo JSON (`data/db.json`) e imagens em `data/uploads/`.
  Simples de operar e fazer backup (é só copiar a pasta `data/`). Fácil de trocar por um
  banco de verdade depois — toda a persistência está isolada em `server/db.js`.
- **Ingestão** por Telegram (long-polling), e-mail (IMAP) e WhatsApp (webhook oficial da Meta).
  Cada canal só liga se estiver configurado no `.env`.

## Instalação

```bash
cd marketplace
npm install
cp .env.example .env      # edite conforme abaixo
npm run seed              # (opcional) cria anúncios de exemplo
npm start
```

Acesse:
- Catálogo: <http://localhost:3000/>
- Painel: <http://localhost:3000/admin> (senha = `ADMIN_PASSWORD` do `.env`)

## Configuração (`.env`)

| Variável | Para que serve |
|---|---|
| `ADMIN_PASSWORD` | Senha do painel `/admin`. **Troque antes de usar de verdade.** |
| `INGEST_MODE` | `backlog` (tudo vai para revisão — recomendado) ou `auto` (publica direto quando o parser reconhece título+preço). |
| `PORT` / `PUBLIC_URL` | Porta e URL pública (a URL é usada em links de imagem). |
| `CURRENCY` / `LOCALE` | Moeda e formato (padrão `BRL` / `pt-BR`). |
| `PIX_KEY` | Chave Pix usada como snapshot nos lotes de conciliação. Padrão: `+5541999401607`. |

### Telegram (recomendado — grátis e imediato)

1. No Telegram, fale com **@BotFather** → `/newbot` → copie o token.
2. Coloque em `TELEGRAM_BOT_TOKEN` no `.env` e reinicie.
3. Mande uma foto (ou álbum) para o bot com a legenda:
   ```
   iPhone 13 128GB
   Bateria 89%, sem marcas
   R$ 2.899,90
   ```
   O bot baixa as imagens, cria o anúncio no backlog e confirma no chat.

- `TELEGRAM_ALLOWED_IDS` (opcional): restringe quem pode enviar (IDs numéricos, separados por vírgula).
- Não precisa de URL pública nem webhook — funciona em qualquer servidor com internet.

### E-mail (IMAP)

Preencha `IMAP_HOST`, `IMAP_PORT`, `IMAP_USER`, `IMAP_PASSWORD`. O sistema lê os e-mails
**não lidos** da caixa, usa o **assunto como título**, o **corpo como descrição** e os
**anexos de imagem** como fotos. E-mails sem imagem são ignorados.

> Gmail: use `imap.gmail.com`, porta `993`, e uma **Senha de app** (não a senha normal).
> Opcional: `EMAIL_ALLOWED_SENDERS` limita quais remetentes são aceitos.

### WhatsApp (opcional)

Diferente do Telegram, o WhatsApp **oficial** (Meta Cloud API) exige conta Business
verificada, app na Meta, **URL pública HTTPS** para o webhook e tem **custo por conversa**.
Por isso vem **desligado**. Para ativar, preencha as variáveis `WHATSAPP_*` no `.env` e
aponte o webhook da Meta para `https://SEU_DOMINIO/webhook/whatsapp`. Detalhes no arquivo
`server/ingest/whatsapp.js`.

## Fluxo de revisão

1. Anúncio chega (Telegram/e-mail/WhatsApp) → entra em **Revisão** (backlog).
2. Operador abre `/admin`, aba **Revisão**: edita título/preço/descrição/categoria, adiciona
   ou remove fotos.
3. **✓ Publicar** → vai para o catálogo do cliente. **Rejeitar** ou **Excluir** conforme o caso.
4. O operador também pode criar anúncios manualmente com **+ Novo anúncio**.

## Estrutura

```
marketplace/
├── server/
│   ├── index.js            # servidor Express + inicializa os canais
│   ├── config.js           # lê o .env
│   ├── db.js               # persistência (arquivo JSON)
│   ├── routes/
│   │   ├── ads.js          # API pública do catálogo
│   │   └── admin.js        # API do painel (protegida por token)
│   ├── middleware/auth.js  # login por senha -> token
│   ├── lib/images.js       # salvar imagens no disco
│   └── ingest/
│       ├── parser.js       # extrai título/preço/descrição (gancho p/ IA)
│       ├── create.js       # transforma conteúdo recebido em anúncio
│       ├── telegram.js     # bot Telegram (long-polling)
│       ├── email.js        # ingestão por IMAP
│       └── whatsapp.js     # webhook WhatsApp (opcional)
├── public/                 # frontend (catálogo + painel)
├── scripts/seed.js         # dados de exemplo
└── data/                   # db.json + uploads (criado em runtime, fora do git)
```

## API (resumo)

**Pública**
- `GET /api/ads?search=&category=&sort=` — anúncios publicados
- `GET /api/ads/:id` — um anúncio
- `GET /api/categories` — categorias

**Admin** (header `Authorization: Bearer <token>`, obtido em `POST /api/admin/login`)
- `GET /api/admin/ads?status=backlog|published|rejected` — lista completa
- `POST /api/admin/ads` — criar (multipart, campo `images`)
- `PUT /api/admin/ads/:id` — editar
- `POST /api/admin/ads/:id/approve|reject|archive` — mudar status
- `POST /api/admin/ads/:id/images` / `DELETE .../images` — gerenciar fotos
- `DELETE /api/admin/ads/:id` — excluir
- `GET/POST /api/admin/companies` — cadastro interno de empresas
- `POST /api/admin/ads/:id/sell` — registrar venda e congelar o valor
- `GET /api/admin/sales` — razão de vendas, totais e agrupamento por empresa
- `GET/POST /api/admin/reconciliations` — lotes de conciliação
- `GET /api/admin/reports/monthly?month=YYYY-MM` — fechamento mensal

## Extração com IA (OpenRouter) — opcional

Além do parser por regras (`server/ingest/parser.js`), há extração por **IA via OpenRouter**
(`server/ingest/ai-parser.js`). Quando ativada, a IA lê título/preço/descrição/categoria a
partir do texto **e da própria imagem** (visão), com **fallback automático para o regex** se
falhar ou não estiver configurada.

Para ativar, defina no `.env`:

```bash
OPENROUTER_API_KEY=sk-or-...            # pegue em https://openrouter.ai/keys
OPENROUTER_MODEL=openai/gpt-4o-mini     # ou anthropic/claude-3.5-sonnet, google/gemini-flash-1.5, etc.
OPENROUTER_VISION=true                  # enviar a imagem ao modelo (precisa de URL pública: Supabase ou PUBLIC_URL)
```

Notas:
- A **visão** só é usada quando a imagem tem URL pública (no Supabase Storage isso é automático;
  localmente, defina `PUBLIC_URL`). Sem URL pública, a IA extrai só do texto.
- O formato de retorno é o mesmo do regex, então o resto do sistema não muda.
- Custo e limites são os do seu modelo escolhido no OpenRouter.

## Notas de segurança

- Troque `ADMIN_PASSWORD`. O painel usa token em memória (renova a cada reinício).
- Coloque a aplicação atrás de HTTPS em produção (ex.: Nginx/Caddy).
- `data/db.json` e `data/uploads/` não vão para o git (contêm dados de runtime).
