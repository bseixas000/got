-- Migracao (spec 05): tabela de reservas (botao Reservar com Pix).
-- Rode UMA vez no Supabase -> SQL Editor, se a tabela ainda nao existe.

create extension if not exists "pgcrypto";

create table if not exists public.reservations (
  id          uuid primary key default gen_random_uuid(),
  ad_id       uuid not null references public.ads(id) on delete cascade,
  buyer_name  text not null,
  buyer_email text not null,
  cpf_masked  text,                              -- NUNCA o CPF completo
  status      text not null default 'active',    -- active | released | confirmed | expired
  pix_txid    text,
  amount      numeric,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

create index if not exists reservations_ad_idx    on public.reservations (ad_id);
create index if not exists reservations_status_idx on public.reservations (status);

-- No maximo UMA reserva ativa por anuncio (o servidor trata o conflito 23505).
create unique index if not exists reservations_one_active
  on public.reservations (ad_id) where status = 'active';

-- Reservas nunca sao expostas ao anon: RLS ligado sem policies (so o service_role acessa).
alter table public.reservations enable row level security;
