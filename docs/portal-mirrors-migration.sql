-- One row per Portal mirrored to another chain. The unique rule is what stops a second mirror:
-- when two people click at once, only one row can be written. Written and read only by the server.
create table if not exists public.portal_mirrors (
  id uuid primary key default gen_random_uuid(),
  source_chain text not null,
  -- lower case
  source_contract text not null,
  token_id integer not null,
  dest_chain text not null,
  -- 'devnet' while testing, so test mirrors never use up a real one
  dest_network text not null,
  user_id uuid references auth.users(id) on delete set null,
  source_wallet text not null,
  dest_wallet text not null,
  -- what the owner signed, kept as evidence
  message text not null,
  signature text not null,
  status text not null default 'releasing' check (status in ('releasing', 'released')),
  dest_asset text,
  dest_signature text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_chain, source_contract, token_id, dest_chain, dest_network)
);

alter table public.portal_mirrors enable row level security;
revoke all on public.portal_mirrors from anon, authenticated;
grant all on public.portal_mirrors to service_role;
