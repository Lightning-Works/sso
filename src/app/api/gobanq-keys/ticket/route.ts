/**
 * GET /api/gobanq-keys/ticket?return=<Keys /recover page>
 * Signed-in person with a sign-in under 10 minutes old → redirect to <return>#gbk-ticket=<ticket>
 * (fragment, so the ticket never reaches server logs). Older sign-in → sign in again, then come back here.
 */
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { allowedReturn, makeTicket, ticketsConfigured, TICKET_FRESH_MS } from '@/lib/gobanqKeys/ticket'

const RATE = { windowMs: 3600_000, max: 10 }
const hits = new Map<string, number[]>()

function limited(userId: string) {
  const now = Date.now()
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < RATE.windowMs)
  recent.push(now)
  hits.set(userId, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > RATE.max
}

const noStore = { 'Cache-Control': 'no-store' }

/** When this browser session last really signed in (password, code, social...), in unix seconds. */
function sessionSignInAt(amr: unknown): number {
  if (!Array.isArray(amr)) return 0
  let latest = 0
  for (const e of amr) {
    if (e && typeof e === 'object' && (e as { method?: string }).method !== 'anonymous') {
      latest = Math.max(latest, Number((e as { timestamp?: number }).timestamp) || 0)
    }
  }
  return latest
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const back = allowedReturn(url.searchParams.get('return'))
  if (!back) return NextResponse.json({ error: 'bad_return' }, { status: 400, headers: noStore })
  if (!ticketsConfigured()) return NextResponse.json({ error: 'not_configured' }, { status: 503, headers: noStore })

  const here = `${url.pathname}?return=${encodeURIComponent(back.toString())}`
  const signIn = NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(here)}`, url.origin), { status: 303, headers: noStore })

  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (error || !claims?.sub) return signIn
  const authAt = sessionSignInAt(claims.amr)
  if (!authAt || Date.now() - authAt * 1000 > TICKET_FRESH_MS) return signIn

  if (limited(claims.sub)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore })
  back.hash = `gbk-ticket=${makeTicket(claims.sub, authAt)}`
  return NextResponse.redirect(back, { status: 303, headers: noStore })
}
