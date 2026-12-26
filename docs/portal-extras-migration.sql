-- What's inside the extra Portals (#778 and up), which have no Ethereum original and so no owner to choose.
-- Drawn at random once, then never changed. Written and read only by the server.
create table if not exists public.portal_extras (
  dest_chain text not null,
  -- 'devnet' while testing, so a test draw never stands for a real one
  dest_network text not null,
  token_id integer not null check (token_id > 777),
  tier text not null check (tier in ('Common', 'Uncommon', 'Rare', 'Epic', 'Legendary')),
  design jsonb not null,
  created_at timestamptz not null default now(),
  primary key (dest_chain, dest_network, token_id)
);

alter table public.portal_extras enable row level security;
revoke all on public.portal_extras from anon, authenticated;
-- No update or delete: a draw is final.
revoke all on public.portal_extras from service_role;
grant select, insert on public.portal_extras to service_role;
