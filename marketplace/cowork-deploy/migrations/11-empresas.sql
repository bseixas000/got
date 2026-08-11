-- Migracao (spec 11): codigo de empresa (agrupador interno, admin-only).
-- Rode UMA vez no Supabase -> SQL Editor.

-- Cadastro de empresas (interno)
create table if not exists public.companies (
  code       text primary key,           -- '001', '002', ... (3 digitos, unico)
  name       text not null,              -- nome interno da empresa/fornecedor
  notes      text,
  created_at timestamptz not null default now()
);
alter table public.companies enable row level security;  -- sem policies: so service_role

-- Vinculo do anuncio com a empresa
alter table public.ads add column if not exists company_code text references public.companies(code);
create index if not exists ads_company_idx on public.ads (company_code);

-- Empresa padrao inicial
insert into public.companies (code, name) values ('001', 'Empresa 001')
on conflict (code) do nothing;
