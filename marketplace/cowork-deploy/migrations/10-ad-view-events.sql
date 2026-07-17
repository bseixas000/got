-- Migracao (spec 09, parte 2): serie temporal de visualizacoes por anuncio.
-- Adiciona ad_id aos eventos (type='ad') para o grafico "visualizacoes ao longo
-- do tempo" no detalhe do anuncio no painel.
-- Rode UMA vez no Supabase -> SQL Editor, DEPOIS da 09-analytics.sql.

alter table public.analytics_events add column if not exists ad_id uuid;

create index if not exists analytics_events_ad_idx
  on public.analytics_events (ad_id, day) where ad_id is not null;
