-- Migracao (spec 09): contador de visualizacoes + eventos de analytics.
-- Rode UMA vez no Supabase -> SQL Editor, se o banco ja existe.

-- Contador de visualizacoes por anuncio.
alter table public.ads add column if not exists views integer not null default 0;

-- Incremento atomico (evita corrida entre funcoes serverless concorrentes).
create or replace function public.increment_ad_views(p_ad_id uuid)
returns void language sql security definer as $$
  update public.ads set views = views + 1 where id = p_ad_id;
$$;

-- Eventos de navegacao do catalogo (pageviews). vid = visitante, sid = sessao.
create table if not exists public.analytics_events (
  id         bigint generated always as identity primary key,
  day        date not null default current_date,
  type       text not null default 'pv',
  path       text,
  vid        text,
  sid        text,
  created_at timestamptz not null default now()
);
create index if not exists analytics_events_day_idx on public.analytics_events (day);

-- Eventos nunca sao expostos ao anon: RLS ligado sem policies (so o service_role acessa).
alter table public.analytics_events enable row level security;
