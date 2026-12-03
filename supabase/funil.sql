-- Funil de vendas do Papo Fluente: contagem por dia, etapa e origem (sem dados pessoais).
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
