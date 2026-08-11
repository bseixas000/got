-- ==========================================================================
--  Schema do banco (Supabase / Postgres) para a plataforma de anuncios.
--  Rode no  Supabase -> SQL Editor -> New query -> Run.
--  Este arquivo cria TUDO do zero (ads + codigo/venda + reservas). Para um banco
--  que ja existe, use as migracoes em cowork-deploy/migrations/ (specs 05/06/07).
-- ==========================================================================

-- gen_random_uuid()
create extension if not exists "pgcrypto";

-- Sequence do codigo sequencial do anuncio (NNB-000001, NNB-000002, ...)
create sequence if not exists ad_ref_seq;

-- Empresas (agrupador interno, admin-only: nunca aparece no catalogo publico)
create table if not exists public.companies (
  code       text primary key,           -- '001', '002', ... (3 digitos)
  name       text not null,
  notes      text,
  created_at timestamptz not null default now()
);
alter table public.companies enable row level security;  -- sem policies: so service_role
insert into public.companies (code, name) values ('001', 'Empresa 001')
on conflict (code) do nothing;

create table if not exists public.ads (
  id           uuid primary key default gen_random_uuid(),
  ref          text unique default ('NNB-' || lpad(nextval('ad_ref_seq')::text, 6, '0')),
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
  sold_at      timestamptz,                          -- null = nao vendido
  views        integer not null default 0,           -- visualizacoes do detalhe
  company_code text references public.companies(code), -- agrupador interno (admin-only)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists ads_company_idx on public.ads (company_code);

-- Incremento atomico do contador de visualizacoes.
create or replace function public.increment_ad_views(p_ad_id uuid)
returns void language sql security definer as $$
  update public.ads set views = views + 1 where id = p_ad_id;
$$;

create index if not exists ads_status_idx     on public.ads (status);
create index if not exists ads_created_at_idx  on public.ads (created_at desc);
create index if not exists ads_category_idx    on public.ads (category);
create index if not exists ads_sold_at_idx     on public.ads (sold_at);
-- usado para agrupar fotos de um mesmo album do Telegram (ver 02-adaptacao-codigo.md)
create index if not exists ads_media_group_idx on public.ads ((source_meta->>'mediaGroupId'));

-- Reservas (botao Reservar com Pix)
create table if not exists public.reservations (
  id          uuid primary key default gen_random_uuid(),
  ad_id       uuid not null references public.ads(id) on delete cascade,
  buyer_name  text not null,
  buyer_email text not null,
  cpf_masked  text,                                  -- NUNCA o CPF completo
  status      text not null default 'active',        -- active | released | confirmed | expired
  pix_txid    text,
  amount      numeric,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists reservations_ad_idx     on public.reservations (ad_id);
create index if not exists reservations_status_idx  on public.reservations (status);
-- garante no maximo UMA reserva ativa por anuncio
create unique index if not exists reservations_one_active
  on public.reservations (ad_id) where status = 'active';

-- Eventos de navegacao do catalogo (pageviews) para o dashboard do painel.
create table if not exists public.analytics_events (
  id         bigint generated always as identity primary key,
  day        date not null default current_date,
  type       text not null default 'pv',   -- 'pv' = pageview | 'ad' = visualizacao de anuncio
  path       text,
  vid        text,
  sid        text,
  ad_id      uuid,                          -- preenchido quando type='ad'
  created_at timestamptz not null default now()
);
create index if not exists analytics_events_day_idx on public.analytics_events (day);
create index if not exists analytics_events_ad_idx
  on public.analytics_events (ad_id, day) where ad_id is not null;
alter table public.analytics_events enable row level security;
-- (sem policies para anon: apenas o service_role acessa os eventos)

-- Rascunhos do bot do Telegram (um por chat): fotos + texto acumulam aqui ate o
-- anuncio estar completo (foto, titulo, preco, descricao). Necessario porque em
-- serverless nao ha memoria entre as chamadas do webhook.
create table if not exists public.telegram_drafts (
  chat_id    text primary key,
  text       text not null default '',
  images     jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.telegram_drafts enable row level security;
-- (sem policies para anon: apenas o service_role acessa os rascunhos)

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
--  funcionando. A policy abaixo so importa se, no futuro, o frontend for ler o
--  Postgres direto com a chave anon: nesse caso, so enxerga anuncios publicados
--  e nao vendidos. As reservas NUNCA sao expostas ao anon.
-- --------------------------------------------------------------------------
alter table public.ads enable row level security;
drop policy if exists "leitura publica de anuncios publicados" on public.ads;
create policy "leitura publica de anuncios publicados"
  on public.ads for select
  to anon
  using (status = 'published' and sold_at is null);

alter table public.reservations enable row level security;
-- (sem policies para anon: apenas o service_role acessa as reservas)

-- O modulo financeiro depende de companies/ads/reservations e fica em uma migracao
-- idempotente separada. Execute migrations/12-financeiro.sql depois deste schema.
