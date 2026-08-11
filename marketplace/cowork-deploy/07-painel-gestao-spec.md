# 07 — Painel de gestão em lista

Status: **implementado** (esta spec documenta o que já está no código).

## Objetivo
Trocar os cards do painel por uma **lista** com **filtros** (data, categoria, status),
**separando vendidos e não vendidos**, mostrando **dias em catálogo** e a **contagem de
reservas** por anúncio. Clicar na linha abre o **detalhe**.

## Dados
- Usa `ads.sold_at` (spec 06) e a tabela `reservations` (spec 05).
- **`reserve_count` é calculado dinamicamente** (contagem por anúncio na própria consulta),
  não é uma coluna persistida — assim nunca fica dessincronizado. Não requer migração extra
  além das specs 05 e 06.

## Backend
`GET /api/admin/ads` aceita `status`, `search`, `category`, `sold` (`true|false`), `from`,
`to`, `sort`. Cada item retorna, além dos campos do anúncio: `reserveCount`, `reserved`
(reserva ativa), `soldAt`, `daysInCatalog`.

## Frontend (`/admin`)
- Barra de filtros: busca (inclui código), **categoria**, **vendidos/não vendidos**, **data**
  (hoje / 7 / 30 dias). As abas de status (revisão/publicados/rejeitados/todos) continuam.
- Lista em linhas: miniatura, código, título, categoria, preço, badges (status, vendido,
  reservado), **dias em catálogo**, **nº de reservas**, data.
- Quando o filtro vendidos/não vendidos está em “ambos”, a lista é dividida em duas seções:
  **Não vendidos** e **Vendidos**.
- Clicar na linha abre o **detalhe** (modal): edição de campos e imagens, publicar/rejeitar/
  despublicar, **confirmar/desfazer venda**, excluir, e a **lista de reservas** (CPF
  mascarado) com botão para **liberar** cada reserva ativa.
- Cabeçalho com contadores: em revisão, publicados, **vendidos**, total.

## Checklist
- [ ] Filtrar por categoria, por status e por data funciona (isolado e combinado).
- [ ] Com o filtro em “ambos”, aparecem as seções Não vendidos / Vendidos.
- [ ] Cada linha mostra dias em catálogo e a contagem de reservas correta.
- [ ] Clicar na linha abre o detalhe; salvar/publicar/vender atualiza a lista.
- [ ] Confirmar venda move o anúncio para a seção Vendidos e some do catálogo público.
