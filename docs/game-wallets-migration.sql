-- The player's chosen game wallet (one per person). Server-only: no browser access at all.
create table if not exists public.game_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  chain text not null default 'solana',
  wallet_address text not null,
  set_at timestamptz not null default now()
);
alter table public.game_wallets enable row level security;
revoke all on public.game_wallets from anon, authenticated;
