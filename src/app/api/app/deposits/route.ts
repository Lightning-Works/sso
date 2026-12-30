/**
 * GET /api/app/deposits?app=sphere-hunter&since=<ISO time>   — server-to-server, read-only.
 * The game server asks which deposits into its pool changed since a time, and credits each
 * CONFIRMED reference once.
 *
 * Auth: header X-LW-App-Deposits-Secret; each app has its own (LW_APP_DEPOSITS_SECRET_SPHERE_HUNTER)
 * and can only see its own deposits.
 * Answer: { deposits: [{ reference, user, player, coin, amount, amountUnits, signature, status, createdAt, confirmedAt, updatedAt }], more, now }
 *   user = the LW-SSO account id (uuid). amount = whole coins as a decimal string ("12.5").
 *   status: started | sent | confirmed | failed | expired. Only "confirmed" may be credited.
 * Before answering it checks open deposits on chain (finalized only).
 */
import { createHash, timingSafeEqual } from 'crypto'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { checkPending, DEPOSIT_APPS, fromBaseUnits } from '@/lib/wallets/deposits'

const SECRET_FOR: Record<string, string> = { 'sphere-hunter': 'LW_APP_DEPOSITS_SECRET_SPHERE_HUNTER' }

function secretOk(app: string, got: string): boolean {
  const expected = (Object.prototype.hasOwnProperty.call(SECRET_FOR, app) && process.env[SECRET_FOR[app]]) || ''
  if (!expected || !got) return false
  return timingSafeEqual(createHash('sha256').update(got).digest(), createHash('sha256').update(expected).digest())
}

const PAGE = 500

export const maxDuration = 60

export async function GET(request: Request) {
  const url = new URL(request.url)
  const app = url.searchParams.get('app') || ''
  if (!secretOk(app, request.headers.get('x-lw-app-deposits-secret') || '') || !DEPOSIT_APPS[app]) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const sinceRaw = url.searchParams.get('since')
  const since = sinceRaw ? new Date(sinceRaw) : new Date(Date.now() - 24 * 3600_000)
  if (Number.isNaN(since.getTime())) return NextResponse.json({ error: 'bad_since' }, { status: 400 })

  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  await checkPending(db, app)

  const now = new Date().toISOString()
  const { data, error } = await db.from('app_deposits')
    .select('reference, user_id, player, coin, amount_units, decimals, tx_signature, status, created_at, confirmed_at, updated_at')
    .eq('app', app).gte('updated_at', since.toISOString()).order('updated_at', { ascending: true }).limit(PAGE + 1)
  if (error) return NextResponse.json({ error: 'failed' }, { status: 500 })
  const rows = (data ?? []).slice(0, PAGE)
  return NextResponse.json({
    now,
    // More rows changed than fit: ask again with since = the last row's updatedAt.
    more: (data ?? []).length > PAGE,
    deposits: rows.map((d) => ({
      reference: d.reference, user: d.user_id, player: d.player, coin: d.coin, amount: fromBaseUnits(String(d.amount_units), d.decimals), amountUnits: String(d.amount_units),
      signature: d.tx_signature, status: d.status, createdAt: d.created_at, confirmedAt: d.confirmed_at, updatedAt: d.updated_at,
    })),
  })
}
