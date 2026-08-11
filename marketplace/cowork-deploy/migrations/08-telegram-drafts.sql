-- Migracao (spec 08): rascunhos do bot do Telegram.
-- O bot passa a acumular fotos + texto num rascunho por chat e SO cria o anuncio
-- quando estiver completo (>=1 foto, titulo, preco e descricao).
-- Rode UMA vez no Supabase -> SQL Editor, se o banco ja existe.

create table if not exists public.telegram_drafts (
  chat_id    text primary key,
  text       text not null default '',
  images     jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Rascunhos nunca sao expostos ao anon: RLS ligado sem policies (so o service_role acessa).
alter table public.telegram_drafts enable row level security;
