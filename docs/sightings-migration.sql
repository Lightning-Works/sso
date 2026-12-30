-- Sightings: where each LW-SSO user signs in and visits from (IP + rough place), to spot bots, shared accounts and fraud.
-- Same record shape as LWB2's sightings (/Users/geoffreymccabe/lwb2/modules/sightings), so one admin heatmap can merge both.
-- Service-only: nobody signed in can read or write it. Written by sighting_record() from src/lib/sightings.ts.

create table if not exists public.sightings (
  id bigserial primary key,
  source text not null check (source ~ '^[a-z0-9-]{1,40}$'),
  app text not null default 'lwsso' check (app ~ '^[a-z0-9-]{1,40}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_id bigint,
  ip inet not null,
  ip_version smallint not null check (ip_version in (4, 6)),
  country text check (char_length(country) <= 8),
  region text check (char_length(region) <= 16),
  city text check (char_length(city) <= 80),
  lat numeric(6, 2) check (lat between -90 and 90),
  lon numeric(6, 2) check (lon between -180 and 180),
  user_agent text check (char_length(user_agent) <= 400),
  accept_language text check (char_length(accept_language) <= 100),
  platform text check (char_length(platform) <= 20),
  at timestamptz not null default now()
);
create index if not exists sightings_user_at on public.sightings (user_id, at desc);
create index if not exists sightings_ip_at on public.sightings (ip, at desc);
create index if not exists sightings_at on public.sightings (at desc);

alter table public.sightings enable row level security;
revoke all on public.sightings from anon, authenticated;
revoke all on sequence public.sightings_id_seq from anon, authenticated;

-- One row per user per IP per 10 minutes; anything more often is dropped. Returns true when a row was written.
create or replace function public.sighting_record(
  p_source text, p_user uuid, p_ip text, p_country text, p_region text, p_city text,
  p_lat numeric, p_lon numeric, p_user_agent text, p_accept_language text, p_platform text
) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_ip inet;
begin
  begin v_ip := p_ip::inet; exception when others then return false; end;
  if exists (select 1 from sightings where user_id = p_user and ip = v_ip and at > now() - interval '10 minutes') then
    return false;
  end if;
  insert into sightings (source, user_id, telegram_id, ip, ip_version, country, region, city, lat, lon, user_agent, accept_language, platform)
  values (
    p_source, p_user,
    (select l.telegram_id::bigint from divigo_links l
      where l.user_id = p_user and l.verified_at is not null and l.telegram_id ~ '^[0-9]{1,18}$'
      order by l.verified_at desc limit 1),
    v_ip, family(v_ip)::smallint,
    left(p_country, 8), left(p_region, 16), left(p_city, 80),
    round(p_lat, 2), round(p_lon, 2),
    left(p_user_agent, 400), left(p_accept_language, 100), left(p_platform, 20)
  );
  return true;
end $$;
revoke all on function public.sighting_record(text, uuid, text, text, text, text, numeric, numeric, text, text, text) from public, anon, authenticated;

-- Per-user summary: first/last seen, last IP and country, distinct IP count, last 20 distinct IPs.
create or replace view public.sighting_users as
select s.user_id,
  min(s.at) as first_seen_at,
  max(s.at) as last_seen_at,
  (array_agg(s.ip order by s.at desc))[1] as last_ip,
  (array_agg(s.country order by s.at desc))[1] as last_country,
  count(distinct s.ip) as ip_count,
  (select array_agg(x.ip) from (
     select s2.ip from sightings s2 where s2.user_id = s.user_id group by s2.ip order by max(s2.at) desc limit 20
   ) x) as recent_ips
from sightings s
group by s.user_id;
revoke all on public.sighting_users from anon, authenticated;
