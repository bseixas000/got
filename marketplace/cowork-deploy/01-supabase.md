# 01 — Supabase (banco + storage)

Objetivo: criar o projeto, a tabela `ads` e o bucket de imagens, e coletar as duas chaves
que a aplicação precisa.

## 1.1 Criar o projeto

1. Acesse <https://supabase.com> → **New project**.
2. Escolha um nome (ex.: `marketplace-anuncios`), uma senha de banco e a região mais próxima.
3. Aguarde o provisionamento (~1–2 min).

## 1.2 Rodar o schema

1. No projeto, abra **SQL Editor → New query**.
2. Cole todo o conteúdo de [`schema.sql`](./schema.sql) e clique em **Run**.
3. Confirme em **Table Editor** que a tabela `ads` apareceu.

## 1.3 Criar o bucket de imagens

1. Vá em **Storage → Create a new bucket**.
2. Nome: `ad-images`.
3. Marque **Public bucket** (as fotos dos anúncios são públicas no catálogo).
4. Create.

> Se preferir um nome diferente, ajuste a variável `SUPABASE_BUCKET` depois.

## 1.4 Coletar as chaves

Vá em **Project Settings → API** e copie:

| Onde usar | Valor |
|---|---|
| `SUPABASE_URL` | **Project URL** (ex.: `https://xxxx.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave **`service_role`** (em *Project API keys*) |

> ⚠️ A chave **service_role** dá acesso total ao banco. Ela só pode ser usada **no servidor**
> (funções serverless do Vercel). **Nunca** coloque no frontend nem faça commit dela.

## 1.5 (Opcional) Migrar dados existentes

Se você já tem anúncios no `data/db.json` local e quer levá-los para o Supabase, rode este
script depois de configurar as variáveis (ele lê o JSON e insere no Postgres):

```bash
# na pasta marketplace/, com SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente
node cowork-deploy/scripts/migrate-json-to-supabase.mjs
```

O script está pronto em [`scripts/migrate-json-to-supabase.mjs`](./scripts/migrate-json-to-supabase.mjs).
Ele **não** copia as imagens locais (que estavam em disco) — para anúncios antigos, re-suba as
fotos pelo painel. Anúncios novos (via bot/e-mail) já vão direto para o Storage.

---

➡️ Próximo: [`02-adaptacao-codigo.md`](./02-adaptacao-codigo.md)
