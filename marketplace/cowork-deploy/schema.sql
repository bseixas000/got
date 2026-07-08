-- ==========================================================================
--  Schema do banco (Supabase / Postgres) para a plataforma de anuncios.
--  Rode no  Supabase -> SQL Editor -> New query -> Run.
-- ==========================================================================

-- gen_random_uuid()
create extension if not exists "pgcrypto";

create table if not exists public.ads (
  id           uuid primary key default gen_random_uuid(),
  title        text not null default 'Anuncio sem titulo',
  price        numeric,                       -- null = "a combinar"
  price_text   text default '',
  currency     text not null default 'BRL',
  description  text default '',
  category     text,
  contact      text,
  images       jsonb not null default '[]'::jsonb,  -- array de URLs publicas
  status       text not null default 'backlog',     -- backlog | published | rejected | archived
  source       text not null default 'manual',      -- manual | telegram | email | whatsapp
  source_meta  jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz
);

create index if not exists ads_status_idx     on public.ads (status);
create index if not exists ads_created_at_idx  on public.ads (created_at desc);
create index if not exists ads_category_idx    on public.ads (category);
-- usado para agrupar fotos de um mesmo album do Telegram (ver 02-adaptacao-codigo.md)
create index if not exists ads_media_group_idx on public.ads ((source_meta->>'mediaGroupId'));

-- Atualiza updated_at automaticamente.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists ads_set_updated_at on public.ads;
create trigger ads_set_updated_at
  before update on public.ads
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------------------------
--  RLS (Row Level Security)
--  O servidor usa a chave SERVICE_ROLE, que IGNORA o RLS -> a API continua
--  funcionando normalmente. A policy abaixo so importa se, no futuro, o
--  frontend for ler o Postgres direto com a chave anon: nesse caso, ele so
--  enxerga anuncios publicados.
-- --------------------------------------------------------------------------
alter table public.ads enable row level security;

drop policy if exists "leitura publica de anuncios publicados" on public.ads;
create policy "leitura publica de anuncios publicados"
  on public.ads for select
  to anon
  using (status = 'published');
