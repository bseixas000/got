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

-- ========================================================================
--  Empresas, vendas, conciliacao e fechamento mensal
-- ========================================================================

create sequence if not exists public.ad_ref_seq start 1;
alter table public.ads
  add column if not exists ref text,
  add column if not exists sold_at timestamptz,
  add column if not exists reserved_by_name text,
  add column if not exists reserved_by_email text,
  add column if not exists reserved_by_cpf text,
  add column if not exists reserved_until timestamptz,
  add column if not exists reserve_txid text;

update public.ads
set ref = 'NNB-' || lpad(nextval('public.ad_ref_seq')::text, 6, '0')
where ref is null;
alter table public.ads alter column ref set default
  ('NNB-' || lpad(nextval('public.ad_ref_seq')::text, 6, '0'));
create unique index if not exists ads_ref_idx on public.ads(ref);

create table if not exists public.companies (
  code       text primary key check (code ~ '^\d{3}$'),
  name       text not null check (nullif(btrim(name), '') is not null),
  notes      text,
  created_at timestamptz not null default now()
);
alter table public.companies enable row level security;
insert into public.companies(code, name) values ('001', 'Empresa 001') on conflict do nothing;

alter table public.ads add column if not exists company_code text references public.companies(code);
create index if not exists ads_company_idx on public.ads(company_code);

create table if not exists public.sales (
  id                    uuid primary key default gen_random_uuid(),
  ad_id                 uuid not null unique references public.ads(id),
  item_ref              text not null,
  item_title_snapshot   text not null,
  company_code          text not null references public.companies(code),
  company_name_snapshot text not null,
  currency              text not null default 'BRL' check (currency = 'BRL'),
  sale_amount_cents     bigint not null check (sale_amount_cents >= 0),
  adjustment_cents      bigint not null default 0,
  adjustment_reason     text,
  payable_amount_cents  bigint generated always as (sale_amount_cents + adjustment_cents) stored,
  sold_at               timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  constraint sales_adjustment_reason_check check (
    adjustment_cents = 0 or nullif(btrim(adjustment_reason), '') is not null
  ),
  constraint sales_payable_nonnegative_check check (sale_amount_cents + adjustment_cents >= 0)
);
create index if not exists sales_company_sold_idx on public.sales(company_code, sold_at desc);
alter table public.sales enable row level security;

create table if not exists public.reconciliation_batches (
  id                    uuid primary key default gen_random_uuid(),
  company_code          text not null references public.companies(code),
  company_name_snapshot text not null,
  currency              text not null default 'BRL' check (currency = 'BRL'),
  status                text not null default 'draft' check (status in ('draft','ready','paid','cancelled')),
  item_count            integer not null default 0 check (item_count >= 0),
  total_amount_cents    bigint not null default 0 check (total_amount_cents >= 0),
  pix_key_snapshot      text not null,
  notes                 text,
  ready_at              timestamptz,
  paid_at               timestamptz,
  payment_reference     text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint reconciliation_paid_data_check check (
    status <> 'paid' or (paid_at is not null and nullif(btrim(payment_reference), '') is not null)
  )
);

create table if not exists public.reconciliation_items (
  batch_id uuid not null references public.reconciliation_batches(id) on delete cascade,
  sale_id  uuid not null unique references public.sales(id),
  primary key(batch_id, sale_id)
);
create index if not exists reconciliation_company_status_idx
  on public.reconciliation_batches(company_code, status, created_at desc);
alter table public.reconciliation_batches enable row level security;
alter table public.reconciliation_items enable row level security;

create table if not exists public.monthly_closings (
  id                    uuid primary key default gen_random_uuid(),
  reference_month       date not null unique check (extract(day from reference_month) = 1),
  timezone              text not null default 'America/Sao_Paulo',
  status                text not null default 'draft' check (status in ('draft','closed')),
  company_count         integer not null default 0,
  item_count            integer not null default 0,
  sale_amount_cents     bigint not null default 0,
  adjustment_cents      bigint not null default 0,
  payable_amount_cents  bigint not null default 0,
  pending_amount_cents  bigint not null default 0,
  batched_amount_cents  bigint not null default 0,
  paid_amount_cents     bigint not null default 0,
  generated_at          timestamptz not null default now(),
  closed_at             timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.monthly_closing_companies (
  closing_id            uuid not null references public.monthly_closings(id) on delete cascade,
  company_code          text not null,
  company_name_snapshot text not null,
  item_count            integer not null,
  sale_amount_cents     bigint not null,
  adjustment_cents      bigint not null,
  payable_amount_cents  bigint not null,
  pending_amount_cents  bigint not null,
  batched_amount_cents  bigint not null,
  paid_amount_cents     bigint not null,
  primary key(closing_id, company_code)
);

create table if not exists public.monthly_closing_items (
  closing_id               uuid not null references public.monthly_closings(id) on delete cascade,
  sale_id                  uuid not null references public.sales(id),
  company_code             text not null,
  company_name_snapshot    text not null,
  item_ref                 text not null,
  item_title_snapshot      text not null,
  sold_at                  timestamptz not null,
  sale_amount_cents        bigint not null,
  adjustment_cents         bigint not null,
  payable_amount_cents     bigint not null,
  reconciliation_state     text not null check (reconciliation_state in ('pending','batched','paid')),
  reconciliation_batch_id uuid,
  primary key(closing_id, sale_id)
);
alter table public.monthly_closings enable row level security;
alter table public.monthly_closing_companies enable row level security;
alter table public.monthly_closing_items enable row level security;

create table if not exists public.admin_audit_log (
  id          uuid primary key default gen_random_uuid(),
  action      text not null,
  entity_type text not null,
  entity_id   text not null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;

create or replace function public.confirm_ad_sale(
  p_ad_id uuid,
  p_sale_amount_cents bigint,
  p_adjustment_cents bigint default 0,
  p_adjustment_reason text default null
) returns public.sales language plpgsql security definer set search_path = public as $$
declare
  v_ad public.ads;
  v_company public.companies;
  v_sale public.sales;
begin
  select * into v_sale from public.sales where ad_id = p_ad_id;
  if found then return v_sale; end if;

  select * into v_ad from public.ads where id = p_ad_id for update;
  if not found then raise exception 'Anuncio nao encontrado'; end if;
  if v_ad.status not in ('published', 'reserved') then raise exception 'Anuncio nao esta disponivel para venda'; end if;
  if v_ad.company_code is null then raise exception 'Empresa e obrigatoria para confirmar a venda'; end if;
  select * into v_company from public.companies where code = v_ad.company_code;
  if not found then raise exception 'Empresa nao encontrada'; end if;
  if p_sale_amount_cents is null or p_sale_amount_cents < 0 then raise exception 'Valor da venda invalido'; end if;
  if p_sale_amount_cents + coalesce(p_adjustment_cents, 0) < 0 then raise exception 'Valor devido nao pode ser negativo'; end if;
  if coalesce(p_adjustment_cents, 0) <> 0 and nullif(btrim(p_adjustment_reason), '') is null then
    raise exception 'Justificativa do ajuste e obrigatoria';
  end if;

  insert into public.sales(ad_id, item_ref, item_title_snapshot, company_code,
    company_name_snapshot, sale_amount_cents, adjustment_cents, adjustment_reason)
  values(v_ad.id, v_ad.ref, v_ad.title, v_company.code, v_company.name,
    p_sale_amount_cents, coalesce(p_adjustment_cents, 0), nullif(btrim(p_adjustment_reason), ''))
  returning * into v_sale;

  update public.ads set status = 'sold', sold_at = v_sale.sold_at,
    reserved_by_name = null, reserved_by_email = null, reserved_by_cpf = null,
    reserved_until = null, reserve_txid = null where id = p_ad_id;
  insert into public.admin_audit_log(action, entity_type, entity_id, details)
    values('sale.confirmed', 'sale', v_sale.id::text, jsonb_build_object('adId', p_ad_id));
  return v_sale;
end $$;

create or replace function public.create_reconciliation_batch(
  p_sale_ids uuid[], p_notes text, p_pix_key text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_company_code text;
  v_company_name text;
  v_count integer;
  v_total bigint;
  v_batch_id uuid;
begin
  if coalesce(array_length(p_sale_ids, 1), 0) = 0 then raise exception 'Selecione ao menos uma venda'; end if;
  select count(*), min(company_code), min(company_name_snapshot), sum(payable_amount_cents)
    into v_count, v_company_code, v_company_name, v_total
    from public.sales where id = any(p_sale_ids);
  if v_count <> array_length(p_sale_ids, 1) then raise exception 'Venda nao encontrada'; end if;
  if (select count(distinct company_code) from public.sales where id = any(p_sale_ids)) <> 1 then
    raise exception 'Um lote deve conter vendas de uma unica empresa';
  end if;
  if exists(select 1 from public.reconciliation_items where sale_id = any(p_sale_ids)) then
    raise exception 'Uma das vendas ja esta em conciliacao';
  end if;
  insert into public.reconciliation_batches(company_code, company_name_snapshot,
    item_count, total_amount_cents, pix_key_snapshot, notes)
  values(v_company_code, v_company_name, v_count, v_total, p_pix_key, nullif(btrim(p_notes), ''))
  returning id into v_batch_id;
  insert into public.reconciliation_items(batch_id, sale_id)
    select v_batch_id, unnest(p_sale_ids);
  insert into public.admin_audit_log(action, entity_type, entity_id, details)
    values('reconciliation.created', 'reconciliation', v_batch_id::text,
      jsonb_build_object('saleIds', p_sale_ids));
  return v_batch_id;
end $$;

create or replace function public.save_monthly_closing(
  p_reference_month date,
  p_close boolean,
  p_overview jsonb,
  p_companies jsonb,
  p_items jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_closing public.monthly_closings;
begin
  select * into v_closing from public.monthly_closings
    where reference_month = p_reference_month for update;
  if found and v_closing.status = 'closed' then raise exception 'Fechamento ja encerrado'; end if;

  insert into public.monthly_closings(reference_month, status, company_count, item_count,
    sale_amount_cents, adjustment_cents, payable_amount_cents, pending_amount_cents,
    batched_amount_cents, paid_amount_cents, generated_at, closed_at)
  values(p_reference_month, case when p_close then 'closed' else 'draft' end,
    coalesce((p_overview->>'companyCount')::integer, 0), coalesce((p_overview->>'itemCount')::integer, 0),
    coalesce((p_overview->>'saleAmountCents')::bigint, 0), coalesce((p_overview->>'adjustmentCents')::bigint, 0),
    coalesce((p_overview->>'payableAmountCents')::bigint, 0), coalesce((p_overview->>'pendingAmountCents')::bigint, 0),
    coalesce((p_overview->>'batchedAmountCents')::bigint, 0), coalesce((p_overview->>'paidAmountCents')::bigint, 0),
    now(), case when p_close then now() else null end)
  on conflict(reference_month) do update set
    status = excluded.status, company_count = excluded.company_count, item_count = excluded.item_count,
    sale_amount_cents = excluded.sale_amount_cents, adjustment_cents = excluded.adjustment_cents,
    payable_amount_cents = excluded.payable_amount_cents, pending_amount_cents = excluded.pending_amount_cents,
    batched_amount_cents = excluded.batched_amount_cents, paid_amount_cents = excluded.paid_amount_cents,
    generated_at = now(), closed_at = excluded.closed_at, updated_at = now()
  returning * into v_closing;

  delete from public.monthly_closing_companies where closing_id = v_closing.id;
  insert into public.monthly_closing_companies
    (closing_id, company_code, company_name_snapshot, item_count, sale_amount_cents,
     adjustment_cents, payable_amount_cents, pending_amount_cents, batched_amount_cents, paid_amount_cents)
  select v_closing.id, x."companyCode", x."companyName", x."itemCount", x."saleAmountCents",
    x."adjustmentCents", x."payableAmountCents", x."pendingAmountCents", x."batchedAmountCents", x."paidAmountCents"
  from jsonb_to_recordset(coalesce(p_companies, '[]'::jsonb)) as x(
    "companyCode" text, "companyName" text, "itemCount" integer, "saleAmountCents" bigint,
    "adjustmentCents" bigint, "payableAmountCents" bigint, "pendingAmountCents" bigint,
    "batchedAmountCents" bigint, "paidAmountCents" bigint);

  delete from public.monthly_closing_items where closing_id = v_closing.id;
  insert into public.monthly_closing_items
    (closing_id, sale_id, company_code, company_name_snapshot, item_ref, item_title_snapshot,
     sold_at, sale_amount_cents, adjustment_cents, payable_amount_cents,
     reconciliation_state, reconciliation_batch_id)
  select v_closing.id, x.id, x."companyCode", x."companyNameSnapshot", x."itemRef",
    x."itemTitleSnapshot", x."soldAt", x."saleAmountCents", x."adjustmentCents",
    x."payableAmountCents", x."reconciliationState", x."reconciliationBatchId"
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(
    id uuid, "companyCode" text, "companyNameSnapshot" text, "itemRef" text,
    "itemTitleSnapshot" text, "soldAt" timestamptz, "saleAmountCents" bigint,
    "adjustmentCents" bigint, "payableAmountCents" bigint,
    "reconciliationState" text, "reconciliationBatchId" uuid);

  insert into public.admin_audit_log(action, entity_type, entity_id, details)
    values(case when p_close then 'monthly_closing.closed' else 'monthly_closing.generated' end,
      'monthly_closing', v_closing.id::text, jsonb_build_object('month', p_reference_month));
  return v_closing.id;
end $$;

-- As funções são chamadas exclusivamente pelo backend com a service_role.
-- Impede que chaves anon/authenticated invoquem RPCs financeiras diretamente.
revoke execute on function public.confirm_ad_sale(uuid, bigint, bigint, text)
  from public, anon, authenticated;
revoke execute on function public.create_reconciliation_batch(uuid[], text, text)
  from public, anon, authenticated;
revoke execute on function public.save_monthly_closing(date, boolean, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.confirm_ad_sale(uuid, bigint, bigint, text) to service_role;
grant execute on function public.create_reconciliation_batch(uuid[], text, text) to service_role;
grant execute on function public.save_monthly_closing(date, boolean, jsonb, jsonb, jsonb) to service_role;
