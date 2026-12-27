-- The ONE LightningWorks wallet (GoBanq Keys, wallet_provider 'gobanq'): at most one per account,
-- and a Solana address can belong to one account only. Applied to the live database 2026-Dec-27.
create unique index if not exists connected_wallets_one_lw_wallet
  on public.connected_wallets (user_id) where wallet_provider = 'gobanq';
create unique index if not exists connected_wallets_solana_one_owner
  on public.connected_wallets (wallet_address) where chain_type = 'solana';
