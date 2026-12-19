-- Proof that a person controls a linked wallet. Written only by the server, after it has
-- checked a signature. connected_wallets alone proves nothing: people can add any address there.
create table if not exists public.wallet_proofs (
  user_id uuid not null references auth.users(id) on delete cascade,
  chain_type text not null check (chain_type in ('solana', 'evm', 'divi')),
  -- EVM addresses are stored in lower case. Solana and Divi addresses are case-sensitive.
  wallet_address text not null,
  verified_at timestamptz not null default now(),
  primary key (user_id, chain_type, wallet_address)
);

alter table public.wallet_proofs enable row level security;
revoke all on public.wallet_proofs from anon, authenticated;
grant select on public.wallet_proofs to authenticated;
grant all on public.wallet_proofs to service_role;

drop policy if exists "Users can read own wallet proofs" on public.wallet_proofs;
create policy "Users can read own wallet proofs" on public.wallet_proofs
  for select to authenticated using (auth.uid() = user_id);

-- This lookup was callable by anyone, signed in or not. Only our server may use it.
revoke execute on function public.app_wallets_by_email(text) from public, anon, authenticated;
grant execute on function public.app_wallets_by_email(text) to service_role;
