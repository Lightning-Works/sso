-- Divi addresses made in LW-SSO. `box` is the recovery phrase, locked with the user's own password in their browser.
-- The server can't open it. Names are in favorite_addresses, like any other saved address.
create table if not exists public.divi_wallets (
  address text primary key check (address ~ '^D[1-9A-HJ-NP-Za-km-z]{25,34}$'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  box jsonb not null check (octet_length(box::text) < 2000),
  created_at timestamptz not null default now()
);
create index if not exists divi_wallets_user on public.divi_wallets (user_id);

alter table public.divi_wallets enable row level security;
-- Add and read your own. Nobody can change or delete one: the coins at that address may depend on it.
revoke all on public.divi_wallets from anon, authenticated;
grant select, insert on public.divi_wallets to authenticated;
grant all on public.divi_wallets to service_role;
create policy "read own" on public.divi_wallets for select to authenticated using (auth.uid() = user_id);
create policy "add own" on public.divi_wallets for insert to authenticated with check (auth.uid() = user_id);
