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

-- =====================================================================
-- Planos, uso, cupons, contatos Enterprise e Painel do Administrador.
-- Só o servidor (chave service_role) grava nestas tabelas.
-- =====================================================================

-- Configurações do site editadas no Painel (planos, preços, vozes, textos da página inicial).
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists "configuracoes publicas" on public.app_settings;
create policy "configuracoes publicas" on public.app_settings for select to anon, authenticated using (true);
grant select on public.app_settings to anon, authenticated;

-- Quem pode abrir o Painel do Administrador.
create table if not exists public.admins (
  email text primary key,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- Plano de cada conta. Sem linha aqui = plano Basic (gratuito).
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'basic' check (plan in ('basic', 'premium', 'enterprise')),
  cycle text check (cycle in ('month', 'year', 'custom')),
  expires_at timestamptz,
  daily_limit int check (daily_limit is null or daily_limit between 0 and 100000),
  note text check (note is null or char_length(note) <= 300),
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
drop policy if exists "ver o proprio plano" on public.subscriptions;
create policy "ver o proprio plano" on public.subscriptions for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

-- Uso por dia (horário de Brasília): mensagens, tempo da IA e erros. Não guarda conteúdo.
create table if not exists public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  messages int not null default 0,
  ai_ms bigint not null default 0,
  errors int not null default 0,
  primary key (user_id, day)
);
create index if not exists usage_daily_day on public.usage_daily (day);
alter table public.usage_daily enable row level security;
drop policy if exists "ver o proprio uso" on public.usage_daily;
create policy "ver o proprio uso" on public.usage_daily for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.usage_daily from anon, authenticated;
grant select on public.usage_daily to authenticated;

create or replace function public.increment_usage(p_user uuid, p_day date, p_ms int, p_ok boolean)
returns int language sql security definer set search_path = public as $$
  insert into public.usage_daily (user_id, day, messages, ai_ms, errors)
  values (p_user, p_day, case when p_ok then 1 else 0 end, greatest(p_ms, 0), case when p_ok then 0 else 1 end)
  on conflict (user_id, day) do update set
    messages = usage_daily.messages + excluded.messages,
    ai_ms = usage_daily.ai_ms + excluded.ai_ms,
    errors = usage_daily.errors + excluded.errors
  returning messages;
$$;
revoke execute on function public.increment_usage(uuid, date, int, boolean) from public, anon, authenticated;
grant execute on function public.increment_usage(uuid, date, int, boolean) to service_role;

-- Cupons de desconto criados no Painel.
create table if not exists public.coupons (
  code text primary key check (code ~ '^[A-Z0-9_-]{3,24}$'),
  kind text not null check (kind in ('percent', 'fixed')),
  value numeric(10, 2) not null check (value > 0),
  plans text[] not null default '{premium}',
  cycles text[] not null default '{month,year}',
  expires_at timestamptz,
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0,
  active boolean not null default true,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);
alter table public.coupons enable row level security;
revoke all on public.coupons from anon, authenticated;

-- Pedidos de contato do plano Enterprise.
create table if not exists public.enterprise_leads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 80),
  email text not null check (char_length(email) between 3 and 200),
  company text check (company is null or char_length(company) <= 120),
  phone text check (phone is null or char_length(phone) <= 30),
  seats int check (seats is null or seats between 1 and 100000),
  message text check (message is null or char_length(message) <= 1500),
  status text not null default 'novo' check (status in ('novo', 'em contato', 'fechado', 'descartado'))
);
alter table public.enterprise_leads enable row level security;
revoke all on public.enterprise_leads from anon, authenticated;

-- Para liberar o Painel, cadastre o e-mail do administrador (rode separado, com o seu e-mail):
--   insert into public.admins (email) values ('seu-email@exemplo.com') on conflict do nothing;

-- Rode uma vez no Supabase: SQL Editor -> New query -> cole tudo -> Run.

create table if not exists public.funnel_daily (
  day date not null,
  event text not null check (char_length(event) between 1 and 40),
  source text not null default 'direto' check (char_length(source) between 1 and 32),
  campaign text not null default '' check (char_length(campaign) <= 48),
  count int not null default 0,
  primary key (day, event, source, campaign)
);
alter table public.funnel_daily enable row level security;
revoke all on public.funnel_daily from anon, authenticated;

create or replace function public.funnel_hit(p_day date, p_event text, p_source text, p_campaign text)
returns void language sql security definer set search_path = public as $$
  insert into public.funnel_daily (day, event, source, campaign, count)
  values (p_day, p_event, p_source, p_campaign, 1)
  on conflict (day, event, source, campaign) do update set count = funnel_daily.count + 1;
$$;
revoke execute on function public.funnel_hit(date, text, text, text) from public, anon, authenticated;
grant execute on function public.funnel_hit(date, text, text, text) to service_role;
