-- Migracao (spec 06): codigo sequencial NNB-000001 + data de venda.
-- Rode UMA vez no Supabase -> SQL Editor, se a tabela `ads` JA existe.
-- (Para um banco novo, o cowork-deploy/schema.sql ja inclui tudo isto.)

create sequence if not exists ad_ref_seq;

alter table public.ads add column if not exists ref text;
alter table public.ads add column if not exists sold_at timestamptz;

-- Default para novos anuncios: NNB-000001, NNB-000002, ...
alter table public.ads
  alter column ref set default ('NNB-' || lpad(nextval('ad_ref_seq')::text, 6, '0'));

-- Backfill dos anuncios existentes, na ordem de criacao.
with ordered as (
  select id, row_number() over (order by created_at) as rn
  from public.ads
  where ref is null
)
update public.ads a
   set ref = 'NNB-' || lpad(o.rn::text, 6, '0')
  from ordered o
 where a.id = o.id;

-- Continua a sequence a partir do maior numero ja usado.
select setval(
  'ad_ref_seq',
  greatest((select count(*) from public.ads), 1),
  (select count(*) > 0 from public.ads)
);

create unique index if not exists ads_ref_key on public.ads (ref);
create index if not exists ads_sold_at_idx on public.ads (sold_at);
