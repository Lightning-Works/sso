-- Permanent copies of a finished Portal's art, and the $LWT that goes with each new Portal.
-- Both are written and read only by the server.

-- Where each Portal's art is on Arweave. files = {"name": {"upload": GoBanq's id, "url": "...", "done": true}}
create table if not exists public.portal_art (
  dest_chain text not null,
  -- 'devnet' while testing
  dest_network text not null,
  token_id integer not null,
  files jsonb not null default '{}',
  -- the NFT's own link, once everything it points to is stored
  uri text,
  updated_at timestamptz not null default now(),
  primary key (dest_chain, dest_network, token_id)
);

-- One gift per Ethereum Portal, ever, however many chains it's mirrored to. GoBanq's payout service collects what's
-- owed, turns the dollars into $LWT at the going rate, and reports back.
create table if not exists public.portal_gifts (
  token_id integer primary key check (token_id between 1 and 777),
  mirror_id uuid not null unique references public.portal_mirrors(id),
  user_id uuid references auth.users(id) on delete set null,
  -- the wallet the Portal went to
  wallet text not null,
  usd numeric not null check (usd > 0),
  status text not null default 'owed' check (status in ('owed', 'claimed', 'paid')),
  batch_id text,
  -- whole $LWT
  amount bigint,
  tx text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.portal_art enable row level security;
alter table public.portal_gifts enable row level security;
revoke all on public.portal_art, public.portal_gifts from anon, authenticated;
grant all on public.portal_art, public.portal_gifts to service_role;
