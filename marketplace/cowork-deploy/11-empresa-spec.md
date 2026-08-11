# 11 — Código de empresa (agrupador interno, admin-only)

Status: **implementado** (esta spec documenta o que já está no código).

## Objetivo
Nível de organização acima do produto: a **EMPRESA** (fornecedor/origem do lote), com código
numérico de 3 dígitos (`001`, `002`, ...).

Regras:
1. O código de empresa aparece **somente no painel do operador** — o catálogo público nunca o vê.
2. Compõe com o código do item: exibição interna `002·NNB-000021`.
3. Serve para separar e filtrar produtos por empresa no painel e nos relatórios.

## Banco
Migração: **`migrations/11-empresas.sql`** (tabela `companies` + coluna `ads.company_code`
com FK + índice + empresa padrão `001`). Banco novo: o `schema.sql` já inclui.
Modo local (JSON): array `companies` e campo `companyCode` no anúncio, com as mesmas regras.

## Backend
- **Privacidade**: `publicView` **não** contém `companyCode`/`companyName` (comentário-guarda
  no código; verificado por teste de chaves em lista, detalhe e resposta da reserva).
  `adminView` inclui `companyCode` e `companyName`.
- CRUD (`/api/admin/companies`): GET lista com `adCount`; POST valida `^\d{3}$` e unicidade
  (409 em duplicata); PUT renomeia/edita notas (código imutável); DELETE retorna **409** se
  houver anúncios vinculados.
- Anúncios: `POST/PUT /api/admin/ads` aceitam `companyCode` (validado contra o cadastro;
  vazio = sem empresa); `GET /api/admin/ads?company=001` filtra.
- Ingestão (Telegram/e-mail): usa `DEFAULT_COMPANY_CODE` se definido **e cadastrado**
  (código inexistente gera aviso no log e o anúncio entra sem empresa — não quebra a FK).

## Painel
- Botão **🏢 Empresas** (topbar): modal com lista (código, nome, nº de anúncios), criação,
  renomear e excluir.
- Select "Empresa" no formulário de novo anúncio e no detalhe (opção "— sem empresa —").
- Lista: código composto `002·NNB-000021` (tooltip mostra o nome; só o código do item
  quando sem empresa).
- Filtro por empresa na barra (ao lado de categoria/vendidos/data).
- CSV de anúncios: colunas **Código** (composto) e **Empresa** (`002 · Nome`).
- Analytics por empresa: fase 2 (não implementado, conforme spec).

## Env opcional
```
DEFAULT_COMPANY_CODE=   # ex.: 001 — empresa atribuída a anúncios vindos de bot/email
```

## Checklist de teste (executado)
- [x] Criar empresa 002; vincular anúncio; lista mostra `002·NNB-0000XX`.
- [x] Filtro por empresa retorna só os anúncios dela.
- [x] `GET /api/ads`, `GET /api/ads/:id` e resposta da reserva sem `companyCode` (checado por chave).
- [x] CSV de anúncios com coluna Empresa.
- [x] Excluir empresa com anúncios → 409; sem vínculos → exclui.
- [x] Código inválido (`12`) → 400; duplicado → 409; empresa inexistente no anúncio → 400.
- [x] Ingestão continua funcionando (com `DEFAULT_COMPANY_CODE` válido usa; inválido ignora com aviso).
