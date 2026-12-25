-- Pictures our cache couldn't fetch (dead origin sites), so we stop retrying them every time. Server-only.
create table if not exists public.nft_thumb_misses (
  path text primary key,
  tries int not null default 1,
  last_try timestamptz not null default now()
);
alter table public.nft_thumb_misses enable row level security;
revoke all on public.nft_thumb_misses from anon, authenticated;
