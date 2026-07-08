# 04 — Checklist final e testes de fumaça

Troque `SEU-APP` pela sua URL do Vercel.

## Infra
- [ ] Projeto Supabase criado; `schema.sql` executado; tabela `ads` visível.
- [ ] Bucket `ad-images` criado e **público**.
- [ ] Variáveis no Vercel: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`,
      `AUTH_SECRET`, `PUBLIC_URL` (após 1º deploy).
- [ ] **Root Directory** do projeto Vercel = `marketplace`.
- [ ] `marketplace/vercel.json`, `marketplace/api/index.js` e `marketplace/server/app.js` existem.

## Testes de API (via terminal)

```bash
BASE=https://SEU-APP.vercel.app

# 1. Catálogo público responde
curl -s "$BASE/api/ads" | head -c 200; echo

# 2. Health mostra os canais ativos
curl -s "$BASE/health"; echo

# 3. Login errado -> 401
curl -s -X POST "$BASE/api/admin/login" -H 'Content-Type: application/json' -d '{"password":"errada"}'; echo

# 4. Login certo -> retorna token
TOKEN=$(curl -s -X POST "$BASE/api/admin/login" -H 'Content-Type: application/json' \
  -d '{"password":"SUA_SENHA"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
echo "token: ${TOKEN:0:12}..."

# 5. Stats do admin (com token)
curl -s "$BASE/api/admin/stats" -H "Authorization: Bearer $TOKEN"; echo

# 6. Sem token -> 401
curl -s "$BASE/api/admin/stats"; echo
```

## Testes no navegador
- [ ] `https://SEU-APP.vercel.app/` abre o **catálogo**.
- [ ] `https://SEU-APP.vercel.app/admin` abre o **painel**; login com `ADMIN_PASSWORD` funciona.
- [ ] Criar um anúncio manual com **imagem** → a foto aparece (URL do Supabase Storage) e o
      anúncio publicado surge no catálogo.
- [ ] Excluir o anúncio → some do catálogo e a imagem é removida do bucket.

## Telegram
- [ ] `getWebhookInfo` aponta para `/webhook/telegram` sem erro.
- [ ] Enviar uma foto com legenda ao bot → responde “em revisão” e o item aparece na aba
      **Revisão** do painel.
- [ ] Álbum (várias fotos) → vira **um** anúncio com várias imagens.

## E-mail (se ativado)
- [ ] Chamar manualmente `curl -H "Authorization: Bearer $CRON_SECRET" "$BASE/api/cron/email-poll"`
      retorna `{ ok: true, processed: N }`.
- [ ] Enviar um e-mail com imagem para a caixa → após o cron, aparece no backlog.

## Segurança
- [ ] `SUPABASE_SERVICE_ROLE_KEY` **não** aparece em nenhum arquivo do `public/` nem no bundle do cliente.
- [ ] `ADMIN_PASSWORD` foi trocada do valor padrão.
- [ ] `AUTH_SECRET`, `CRON_SECRET`, `TELEGRAM_WEBHOOK_SECRET` são strings aleatórias.
- [ ] RLS ligado na tabela `ads` (a API usa service_role e ignora; leitura anônima só vê publicados).

## Problemas comuns
| Sintoma | Causa provável | Correção |
|---|---|---|
| 404 em `/api/*` | Root Directory errado ou `vercel.json` ausente | Root = `marketplace`, copiar `vercel.json` |
| Imagens não salvam | Bucket errado / não público / multer em disco | `SUPABASE_BUCKET`, bucket público, memoryStorage (2.8) |
| Login “cai” a cada request | Auth ainda em memória | Aplicar `auth.js` com token assinado (2.7) |
| Telegram não chega | Webhook não registrado / segredo divergente | Rodar `set-telegram-webhook.mjs`, conferir `TELEGRAM_WEBHOOK_SECRET` |
| Cron não roda | Plano Hobby | Usar inbound-email por webhook (2.11) ou Vercel Pro |
| `store is not a function` / undefined | Faltou `await` em `store.*` | Tornar handlers `async` e usar `await` (2.6) |
