/**
 * Ambassador program (docs/ambassador-migration.sql). An ambassador link (https://lw.cr/<code>, or /r/<code> here)
 * leaves the code in the REF_COOKIE cookie on this site for 30 days. Whenever a signed-in request arrives with that
 * cookie (middleware.ts), the account is made that ambassador's client if it's new (made in the last 24 hours, the
 * database checks the rules), and the cookie is cleared either way. Every LightningWorks app signs in here, so this
 * catches sign-ups from all of them.
 */
export const REF_COOKIE = 'lw_ref'
export const REF_DAYS = 30
export const CODE_RE = /^[a-z0-9_-]{3,24}$/

/** Calls a service-only database function over REST (works in the middleware's runtime, no client library). */
export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    cache: 'no-store',
  })
  if (!r.ok) return null
  return (await r.json()) as T
}

export async function attach(member: string, code: string, app?: string | null): Promise<boolean> {
  if (!CODE_RE.test(code)) return false
  return (await rpc<boolean>('amb_attach', { p_member: member, p_code: code, p_app: app || null })) === true
}
