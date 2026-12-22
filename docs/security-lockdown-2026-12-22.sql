-- 1. Users could change their own role (e.g. to superadmin). Only these columns may be changed by a user's own session now;
--    role changes go through /api/admin/users/[id] on the server.
revoke update on public.profiles from anon, authenticated;
grant update (username, display_name, avatar_url, avatar_outer_color, avatar_inner_color, avatar_pan_x, avatar_pan_y, avatar_zoom, updated_at)
  on public.profiles to authenticated;

-- 2. These "service role can write" policies applied to everyone, signed out included, so anyone could rewrite NFT owners,
--    cached balances and cached NFTs (which gate comics and loans). The server's service role skips these rules anyway.
drop policy if exists "Service role can write nft data" on public.lw_nft_data;
drop policy if exists "Service role can write nft cache" on public.nft_cache;
drop policy if exists "Service role can write cache" on public.token_balances_cache;
revoke insert, update, delete, truncate on public.lw_nft_data, public.nft_cache, public.token_balances_cache from anon, authenticated;

-- 3. Users could write their own DiviGo and Telegram link rows with any values (someone else's Telegram id, a fake
--    "verified" time), then read that person's balance or send them transfer requests. Only the server writes these.
drop policy if exists "divigo_links_self" on public.divigo_links;
create policy "divigo_links_self" on public.divigo_links for select to authenticated using (auth.uid() = user_id);
drop policy if exists "platform_identities_self" on public.platform_identities;
create policy "platform_identities_self" on public.platform_identities for select to authenticated using (auth.uid() = user_id);
revoke insert, update, delete, truncate on public.divigo_links, public.platform_identities, public.divigo_app_grants, public.divigo_requests, public.divigo_app_audit from anon, authenticated;
