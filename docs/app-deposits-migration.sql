-- Coin deposits from a person's own wallet into an app's pool (first: $LWT into Sphere Hunter).
-- Each row has a one-time Solana Pay style reference; the app credits each reference once.
-- Server-only: no browser access at all.
create table if not exists public.app_deposits (
  id uuid primary key default gen_random_uuid(),
  app text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  coin text not null,
  mint text not null,
  pool text not null,
  amount_units numeric(30, 0) not null check (amount_units > 0),
  decimals int not null,
  reference text not null unique,
  from_address text not null,
  tx_signature text unique,
  status text not null default 'started' check (status in ('started', 'sent', 'confirmed', 'failed', 'expired')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index if not exists app_deposits_app_updated on public.app_deposits (app, updated_at);
create index if not exists app_deposits_pending on public.app_deposits (status, created_at) where status in ('started', 'sent');
create index if not exists app_deposits_user_created on public.app_deposits (user_id, created_at);
alter table public.app_deposits enable row level security;
revoke all on public.app_deposits from anon, authenticated;
alter table public.app_deposits add column if not exists player text check (player is null or player ~ '^[A-Za-z0-9-]{1,64}$');
-- Audit fixes (2026-Dec-30): rotate checks by last-checked time; updated_at always from the database clock.
alter table public.app_deposits add column if not exists last_checked_at timestamptz;
create index if not exists app_deposits_check_order on public.app_deposits (app, status, last_checked_at nulls first) where status in ('started', 'sent');
create or replace function public.app_deposits_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.app_deposits_touch() from public, anon, authenticated;
drop trigger if exists app_deposits_touch on public.app_deposits;
create trigger app_deposits_touch before insert or update on public.app_deposits
  for each row execute function public.app_deposits_touch();
-- Re-audit fixes (2026-Dec-30): a signature the browser reports is only a CLAIM (not unique, checked
-- like any other); tx_signature is set only on confirm. updated_at moves only when what the game
-- reads changes, never for routine checks.
alter table public.app_deposits add column if not exists claimed_signature text check (claimed_signature is null or claimed_signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,90}$');
create index if not exists app_deposits_recheck on public.app_deposits (app, status, last_checked_at nulls first) where status in ('expired', 'failed');
create or replace function public.app_deposits_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT'
     or new.status is distinct from old.status
     or new.tx_signature is distinct from old.tx_signature
     or new.note is distinct from old.note
     or new.confirmed_at is distinct from old.confirmed_at then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end $$;
revoke all on function public.app_deposits_touch() from public, anon, authenticated;
