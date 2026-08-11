# 06 — Data de publicação e código único do anúncio

Status: **implementado** (esta spec documenta o que já está no código).

## Objetivo
Cada anúncio exibe a **data de publicação** e um **código sequencial** `NNB-000001`
(catálogo e painel), e é **buscável pelo código**.

## Dados / migração
- `ads.ref` — texto único, gerado por sequence: `NNB-` + número com 6 dígitos.
- `ads.sold_at` — timestamp da venda (usado na spec 07; incluído aqui na mesma migração).
- Postgres: rode **`migrations/06-codigo-e-venda.sql`** (cria a sequence `ad_ref_seq`,
  as colunas, o default, faz backfill dos existentes e ajusta a sequence). Um banco novo
  já vem com tudo pelo `schema.sql`.
- Modo local (JSON): o contador fica em `data/db.json` → `meta.refSeq`.

## Backend
- `createAd()` atribui `ref` (sequence no Postgres; contador no JSON).
- `listAds({ search })` também casa pelo `ref` (busca por código).
- `publicView`/`adminView` expõem `ref`, `publishedAt` e `createdAt`.

## Frontend
- Catálogo: card e detalhe mostram `NNB-XXXXXX · <data>`.
- Painel: coluna com o código e a data; a busca aceita o código.

## Checklist
- [ ] Migração rodada; anúncios existentes receberam `ref` na ordem de criação.
- [ ] Novo anúncio recebe o próximo código sequencial.
- [ ] Buscar por `NNB-000003` no catálogo e no painel retorna o anúncio certo.
- [ ] Card e detalhe mostram a data de publicação.
