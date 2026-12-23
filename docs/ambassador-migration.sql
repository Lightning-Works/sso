-- Ambassador program (Geoff 2026-Dec-22): every LightningWorks account gets a link, https://lw.cr/<code>. Someone who
-- opens it and then makes a LightningWorks account (in any app) becomes that ambassador's client. LightningWorks-wide,
-- tracking only for now (no rewards yet; every join is recorded from day 1 so rewards can be added later).
-- Modelled on Goatopia's Team/Invites (apps/telegram-game: v1_invitations + v1_invitations_levels, 7 levels deep), but
-- kept up to date a little at a time instead of rebuilt every hour: a join adds at most 7 rows and bumps at most 8
-- cached counters, so nothing is ever recounted.
--   ambassadors      one row per account that has a code: the code, and cached counts (direct = brought in themselves,
--                    team = everyone down to level 7).
--   ambassador_links who brought in whom (one row per client, set once, never changed).
--   ambassador_tree  every ambassador above each client, with how many levels up (1 = brought them in directly).
-- All tables are service-role only (RLS on, no policies); apps reach them through the SSO's /api/app/ambassador and
-- the /r/<code> link route, which call the functions below.

create table if not exists ambassadors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  custom boolean not null default false,          -- the owner picked it (else a random number)
  direct int not null default 0,
  team int not null default 0,
  clicks int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ambassadors_board on ambassadors (team desc, direct desc) where team > 0;

create table if not exists ambassador_links (
  member uuid primary key references auth.users(id) on delete cascade,
  referrer uuid not null references auth.users(id) on delete cascade,
  code text not null,                              -- the code they came in on
  app text,                                        -- the app they were signing in to, if known
  created_at timestamptz not null default now()
);
create index if not exists ambassador_links_referrer on ambassador_links (referrer, created_at desc);

create table if not exists ambassador_tree (
  ancestor uuid not null references auth.users(id) on delete cascade,
  member uuid not null references auth.users(id) on delete cascade,
  level smallint not null check (level between 1 and 7),
  created_at timestamptz not null default now(),
  primary key (ancestor, member)
);
create index if not exists ambassador_tree_member on ambassador_tree (member);
create index if not exists ambassador_tree_levels on ambassador_tree (ancestor, level, created_at desc);

alter table ambassadors enable row level security;
alter table ambassador_links enable row level security;
alter table ambassador_tree enable row level security;

-- A user's code, made on first ask: a random 7-digit number (lw.cr's own short links are 6 letters and digits, so the
-- two never meet).
create or replace function amb_code(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  select code into c from ambassadors where user_id = p_user;
  if c is not null then return c; end if;
  if not exists (select 1 from auth.users where id = p_user) then return null; end if;
  loop
    c := (1000000 + floor(random() * 9000000))::int::text;
    begin
      insert into ambassadors (user_id, code) values (p_user, c);
      return c;
    exception when unique_violation then
      select code into c from ambassadors where user_id = p_user;   -- made at the same moment by another call
      if c is not null then return c; end if;
    end;
  end loop;
end $$;

-- Their own code: 3-24 of a-z 0-9 _ -, not only digits (those are the random ones), not a word the site uses.
-- Answers 'ok', 'bad' or 'taken'. The old code stops working (Goatopia did the same with short_link_code).
create or replace function amb_set_code(p_user uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare c text := lower(trim(coalesce(p_code, '')));
begin
  if c !~ '^[a-z0-9_-]{3,24}$' or c ~ '^[0-9]+$'
     or c in ('admin', 'api', 'app', 'apps', 'login', 'signup', 'account', 'help', 'support', 'lightningworks', 'divigo',
              'gobanq', 'kinetink', 'addcode', 'githubreload', 'c2cr') then return 'bad'; end if;
  perform amb_code(p_user);
  if exists (select 1 from ambassadors where code = c and user_id <> p_user) then return 'taken'; end if;
  update ambassadors set code = c, custom = true where user_id = p_user;
  return 'ok';
end $$;

-- Who a code belongs to, counting the click (the /r/<code> route).
create or replace function amb_open(p_code text) returns uuid
language sql security definer set search_path = public as $$
  update ambassadors set clicks = clicks + 1 where code = lower(trim(p_code)) returning user_id;
$$;

-- A new account came in on a code: make them that ambassador's client. Only an account made in the last 24 hours, with
-- no ambassador yet, never their own code and never someone below them (Goatopia's rules). Answers true if attached.
create or replace function amb_attach(p_member uuid, p_code text, p_app text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare r uuid; made timestamptz;
begin
  select user_id into r from ambassadors where code = lower(trim(coalesce(p_code, '')));
  if r is null or r = p_member then return false; end if;
  select created_at into made from auth.users where id = p_member;
  if made is null or made < now() - interval '24 hours' then return false; end if;
  if exists (select 1 from ambassador_links where member = p_member) then return false; end if;
  if exists (select 1 from ambassador_tree where ancestor = p_member and member = r) then return false; end if;
  insert into ambassador_links (member, referrer, code, app) values (p_member, r, lower(trim(p_code)), left(p_app, 60))
    on conflict (member) do nothing;
  if not found then return false; end if;
  insert into ambassador_tree (ancestor, member, level)
    select r, p_member, 1
    union all
    select t.ancestor, p_member, t.level + 1 from ambassador_tree t where t.member = r and t.level < 7
    on conflict do nothing;
  update ambassadors set direct = direct + 1 where user_id = r;
  update ambassadors a set team = team + 1 from ambassador_tree t where t.member = p_member and t.ancestor = a.user_id;
  -- An ancestor with no code row yet (can't happen: you need a code to bring someone in) would be skipped above.
  return true;
end $$;

-- What an app's Ambassador tab shows for one user.
create or replace function amb_summary(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a ambassadors; out jsonb;
begin
  perform amb_code(p_user);
  select * into a from ambassadors where user_id = p_user;
  if a.user_id is null then return null; end if;
  select jsonb_build_object(
    'code', a.code, 'custom', a.custom, 'direct', a.direct, 'team', a.team, 'clicks', a.clicks,
    'rank', case when a.team > 0 then (select count(*) + 1 from ambassadors b where b.team > a.team or (b.team = a.team and b.direct > a.direct)) end,
    'levels', coalesce((select jsonb_agg(jsonb_build_object('level', level, 'n', n) order by level)
                        from (select level, count(*) n from ambassador_tree where ancestor = p_user group by level) x), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.display_name, ''), p.username, 'Player'),
                                                            'level', t.level, 'at', t.created_at, 'team', coalesce(b.team, 0)) order by t.created_at desc)
                        from (select * from ambassador_tree where ancestor = p_user order by created_at desc limit 100) t
                        left join profiles p on p.id = t.member left join ambassadors b on b.user_id = t.member), '[]'::jsonb),
    'by', (select coalesce(nullif(p.display_name, ''), p.username) from ambassador_links l join profiles p on p.id = l.referrer where l.member = p_user)
  ) into out;
  return out;
end $$;

-- The ambassador leaderboard: the top ones by team size, then direct. Cheap: an index on the cached counts.
create or replace function amb_board(p_limit int default 100) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user', a.user_id, 'name', coalesce(nullif(p.display_name, ''), p.username, 'Player'),
                                               'avatar', p.avatar_url, 'direct', a.direct, 'team', a.team) order by a.team desc, a.direct desc), '[]'::jsonb)
  from (select * from ambassadors where team > 0 order by team desc, direct desc limit least(greatest(p_limit, 1), 500)) a
  left join profiles p on p.id = a.user_id;
$$;

revoke all on function amb_code(uuid), amb_set_code(uuid, text), amb_open(text), amb_attach(uuid, text, text),
  amb_summary(uuid), amb_board(int) from public, anon, authenticated;
grant execute on function amb_code(uuid), amb_set_code(uuid, text), amb_open(text), amb_attach(uuid, text, text),
  amb_summary(uuid), amb_board(int) to service_role;
