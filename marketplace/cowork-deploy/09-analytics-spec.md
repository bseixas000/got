# 09 — Contador de visualizações + Analytics no painel

Status: **implementado** (esta spec documenta o que já está no código).

## Objetivo
1. **Contador de visualizações por anúncio**, exibido no card do catálogo, no detalhe e no
   painel do operador.
2. **Área de Analytics no painel** (`/admin` → aba 📊 Analytics): visitas, sessões,
   visitantes únicos, gráfico diário e anúncios mais vistos.

## Como funciona (dados primários — sem conta externa)
- **Visualização de anúncio**: cada abertura do detalhe (`GET /api/ads/:id`) incrementa
  `ads.views` (no Postgres via função atômica `increment_ad_views`, criada na migração).
- **Visitas/sessões**: o catálogo envia um beacon (`POST /api/track`) com:
  - `vid` — id de visitante (persistente, `localStorage`)
  - `sid` — id de sessão (zera ao fechar a aba, `sessionStorage`)
  Os eventos caem em `analytics_events` (Supabase) ou `events` (JSON local, com teto de 50k).
- **Dashboard** (`GET /api/admin/analytics?days=7|14|30|90`, autenticado):
  - KPIs: visitas hoje / 7 dias / período; visitantes e sessões (únicos); total de
    visualizações de anúncios.
  - Gráfico de colunas (série única) de visitas por dia, com tooltip por dia.
  - Top 10 anúncios por visualizações (clique abre o detalhe).
- Sem cookies de terceiros e sem dados pessoais — os ids são aleatórios e anônimos.

## Google Analytics 4 (opcional)
Defina `GA_MEASUREMENT_ID` (formato `G-XXXXXXX`) nas variáveis de ambiente e o catálogo
injeta o gtag automaticamente. Os relatórios do GA ficam no painel do Google. O dashboard
interno **não depende** do GA — puxar dados da API do GA exigiria service account/OAuth,
por isso o painel usa os dados primários.

## Migração
Banco existente: rode **`migrations/09-analytics.sql`** (coluna `views` + função
`increment_ad_views` + tabela `analytics_events`). Banco novo: o `schema.sql` já inclui.

## Checklist de teste
- [ ] Abrir o detalhe de um anúncio 3× → contador mostra 3 no card e no painel.
- [ ] Navegar no catálogo → “Visitas hoje” sobe no dashboard.
- [ ] Dois navegadores diferentes → 2 visitantes; mesma aba recarregada → 1 sessão.
- [ ] Trocar o período (7/14/30/90) atualiza tiles e gráfico.
- [ ] Tooltip aparece ao passar o mouse nas colunas.
- [ ] Top anúncios ordenado por views; clique abre o detalhe.
- [ ] `/api/admin/analytics` sem token → 401.
- [ ] (Se GA configurado) o gtag aparece no `<head>` do catálogo.
