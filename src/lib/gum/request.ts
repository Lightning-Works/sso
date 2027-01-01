/** What every gum call shares: which sites may ask, who is asking, and error replies. */
import { createClient as createServiceClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { GoBanqApiError } from '@/lib/gobanq/assetsClient'
import { GUM_OPEN, GUM_ORIGINS } from './config'
import { gumSeries, type GumSeries } from './series'

/** A refusal the person should read. */
export class GumError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}
const LATER = "That didn't go through. Please try again in a minute."

const hits = new Map<string, number[]>()
function tooMany(userId: string): boolean {
  const now = Date.now()
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < 60_000)
  recent.push(now)
  hits.set(userId, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > 90
}

export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') ?? ''
  return GUM_ORIGINS.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', Vary: 'Origin' }
    : { Vary: 'Origin' }
}

export interface GumContext { userId: string; superadmin: boolean; db: SupabaseClient; series: GumSeries }

/** The sign-in token goes in the Authorization header. Cookies are never looked at, so another site can't act for someone. */
export async function gumRoute(request: Request, run: (ctx: GumContext) => Promise<object>): Promise<NextResponse> {
  const headers = { ...corsHeaders(request), 'Cache-Control': 'no-store' }
  const reply = (status: number, body: object) => NextResponse.json(body, { status, headers })
  try {
    const token = request.headers.get('authorization')?.match(/^Bearer (\S{20,4096})$/)?.[1]
    if (!token) throw new GumError(401, 'Sign in first')
    const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: { user } } = await db.auth.getUser(token)
    if (!user) throw new GumError(401, 'Sign in first')
    const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).single()
    const superadmin = profile?.role === 'superadmin'
    if (!GUM_OPEN && !superadmin) throw new GumError(404, 'Not found')
    if (tooMany(user.id)) throw new GumError(429, 'Too many tries. Wait a minute.')
    const series = gumSeries()
    if (!series) throw new GumError(503, "Gum isn't connected yet")
    return reply(200, await run({ userId: user.id, superadmin, db, series }))
  } catch (e) {
    if (e instanceof GumError) return reply(e.status, { error: e.message })
    if (e instanceof GoBanqApiError && ['CONFLICT', 'NOT_FOUND', 'PAUSED', 'VALIDATION'].includes(e.code)) return reply(e.status, { error: e.message })
    console.error('gum failed:', (e as Error).message)
    return reply(503, { error: LATER })
  }
}
