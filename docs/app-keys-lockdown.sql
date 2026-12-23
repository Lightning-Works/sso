-- Browsers could read admin_api_key and api_secret_hash on apps and characters. Now only the server can.
-- Run AFTER the code that stopped using select('*') is live. Column lists match src/lib/apps/publicColumns.ts;
-- a new public column must be granted here and added there.
begin;
revoke all on public.apps, public.characters from anon, authenticated;

grant select (id, company_id, name, slug, app_header_img, app_side_img, created_at, character_info, chat_api_key, theme, redirect_origins, divigo_enabled, login_methods)
  on public.apps to anon, authenticated;
grant select (id, name, slug, company_id, app_id, side_img, character_info, chat_api_key, created_at, updated_at)
  on public.characters to anon, authenticated;

-- Row rules still limit all of these to superadmins.
grant insert (name, slug, company_id, app_header_img, theme, redirect_origins, divigo_enabled),
      update (name, slug, company_id, app_header_img, theme, redirect_origins, divigo_enabled, app_side_img, character_info, chat_api_key)
  on public.apps to authenticated;
grant insert (name, slug, company_id, app_id),
      update (side_img, character_info, chat_api_key, updated_at)
  on public.characters to authenticated;
commit;
