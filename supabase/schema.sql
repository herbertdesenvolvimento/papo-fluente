-- Papo Fluente: tabela com os dados de cada conta (perfil, ajustes, conversas e progresso).
-- Cole tudo no Supabase em SQL Editor → New query → Run. Pode rodar mais de uma vez.

create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  -- Limite de ~4 MB por conta, para ninguém lotar o banco gratuito.
  constraint user_data_size check (pg_column_size(data) < 4000000)
);

-- Cada pessoa só enxerga e altera a própria linha.
alter table public.user_data enable row level security;

drop policy if exists "ler os próprios dados" on public.user_data;
create policy "ler os próprios dados" on public.user_data
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "criar os próprios dados" on public.user_data;
create policy "criar os próprios dados" on public.user_data
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "alterar os próprios dados" on public.user_data;
create policy "alterar os próprios dados" on public.user_data
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "apagar os próprios dados" on public.user_data;
create policy "apagar os próprios dados" on public.user_data
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.user_data from anon;
grant select, insert, update, delete on public.user_data to authenticated;
