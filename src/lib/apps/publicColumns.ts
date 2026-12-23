import type { LoginTheme } from '@/lib/theme'

/**
 * The parts of `apps` and `characters` a browser may read. Never use select('*') on either table:
 * the database refuses it, because admin_api_key and api_secret_hash are for the server only
 * (docs/app-keys-lockdown.sql). chat_api_key is public by design: it's in the chat window's address.
 */
const APP_COLUMNS =
  'id, company_id, name, slug, app_header_img, app_side_img, created_at, character_info, chat_api_key, theme, redirect_origins, divigo_enabled, login_methods'

const CHARACTER_COLUMNS =
  'id, name, slug, company_id, app_id, side_img, character_info, chat_api_key, created_at, updated_at'

/** With the company each one belongs to. */
export const APP_WITH_COMPANY: string = `${APP_COLUMNS}, companies(name, slug, logo_url, theme)`
export const CHARACTER_WITH_OWNERS: string = `${CHARACTER_COLUMNS}, companies(name), apps(name)`

export interface PublicApp {
  id: number
  company_id: number | null
  name: string
  slug: string
  app_header_img: string | null
  app_side_img: string | null
  character_info: string | null
  chat_api_key: string | null
  theme: LoginTheme | null
  redirect_origins: string[] | null
  divigo_enabled: boolean | null
  login_methods: string[] | null
  companies: { name: string; slug: string; logo_url: string | null; theme: LoginTheme | null } | null
}
