-- What goes inside a mirrored Portal: 5 characters the owner picks, each a still or a paid animation.
-- Every table here is written and read only by the server.

-- The owner's choices until the Portal is mirrored. picks = [{"image": "...", "clip": uuid|null}, ...]
create table if not exists public.portal_drafts (
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id integer not null,
  dest_chain text not null,
  picks jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, token_id, dest_chain)
);

-- One row per animation asked for. Every finished one is kept, chosen or not.
create table if not exists public.portal_clips (
  id uuid primary key default gen_random_uuid(),
  -- kept without its owner if the account goes, because a mirrored Portal may show it
  user_id uuid references auth.users(id) on delete set null,
  image text not null,
  prompt text not null,
  status text not null check (status in ('unpaid', 'paid', 'making', 'ready', 'failed')),
  -- the exact amount to pay, in the smallest unit (8 decimals). It names the order.
  amount bigint,
  pay_to text,
  -- only payments in later blocks count
  from_block integer,
  paid_tx text,
  job text,
  tries integer not null default 0,
  video text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- No two orders ever share an amount, and no payment is ever used twice.
create unique index if not exists portal_clips_amount on public.portal_clips (pay_to, amount) where amount is not null;
create unique index if not exists portal_clips_paid_tx on public.portal_clips (paid_tx, amount) where paid_tx is not null;
create index if not exists portal_clips_user on public.portal_clips (user_id, created_at desc);

-- The final choice, fixed when the Portal is mirrored.
alter table public.portal_mirrors add column if not exists design jsonb;

alter table public.portal_drafts enable row level security;
alter table public.portal_clips enable row level security;
revoke all on public.portal_drafts, public.portal_clips from anon, authenticated;
grant all on public.portal_drafts, public.portal_clips to service_role;

-- Pictures and finished clips. Anyone can view; only the server can add.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('portal-art', 'portal-art', true, array['image/webp', 'video/mp4'])
on conflict (id) do nothing;
